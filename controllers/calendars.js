const { randomUUID } = require('node:crypto');
const Calendars = require('../models/Calendars');
const CalendarClient = require('../models/CalendarClient');
const CalendarConfiguration = require('../models/CalendarConfiguration');
const { writeAudit, withAuditTransaction } = require('../helpers/audit');
const { getAccessibleCalendarOwners, canAccessCalendar } = require('../helpers/calendar-access');
const { clientNameKey } = require('../services/calendar-clients');
const { argentinaYear, calendarFingerprint, completeYears, ensureCalendarYears, writeSystemMaintenanceAudit } = require('../services/calendar-maintenance');

const active = { deletedAt: null };

class CalendarError extends Error {
    constructor(status, message, duplicate) {
        super(message);
        this.status = status;
        this.duplicate = duplicate;
    }
}

const handleError = (res, error, fallback) => {
    if (error instanceof CalendarError) {
        return res.status(error.status).json({ ok: false, msg: error.message, duplicate: error.duplicate });
    }
    if (error.name === 'ValidationError' || error.name === 'CastError') {
        return res.status(400).json({ ok: false, msg: 'La configuración del calendario no es válida.' });
    }
    if (error.code === 11000) {
        return res.status(409).json({ ok: false, msg: 'Ya existe un calendario con esa configuración o identificador.' });
    }
    console.error(fallback, error);
    return res.status(500).json({ ok: false, msg: fallback });
};

const calendarTitle = (value) => {
    const title = typeof value === 'string' ? value.trim() : '';
    if (!title || title.length > 200) throw new CalendarError(400, 'Ingresá un nombre de calendario de hasta 200 caracteres.');
    return title;
};

const lockClient = async (cliente, session) => {
    // Serialize changes to a customer's assignments, including concurrent restores.
    const result = await CalendarClient.updateOne({ _id: cliente }, { $inc: { revision: 1 } }, { session });
    if (!result.matchedCount) throw new CalendarError(404, 'Seleccioná un cliente existente.');
};

const ensureAvailableTitle = async (cliente, titleStore, session, currentId) => {
    const filter = { ...active, cliente, titleStore };
    if (currentId) filter._id = { $ne: currentId };
    if (await Calendars.exists(filter).session(session)) {
        throw new CalendarError(409, 'Ya existe un calendario activo con ese nombre para el cliente.');
    }
};

const ensureAvailableConfiguration = async (cliente, configurationId, session, currentId) => {
    const filter = { ...active, cliente, configurationId };
    if (currentId) filter._id = { $ne: currentId };
    if (await Calendars.exists(filter).session(session)) {
        throw new CalendarError(409, 'El cliente ya usa esta configuración de calendario.');
    }
};

const getAssignment = async (user, filter, session) => {
    const assignment = await Calendars.findOne(filter).session(session || null).lean();
    if (!assignment) throw new CalendarError(404, 'Calendario no encontrado.');
    if (!(await canAccessCalendar(user, assignment))) throw new CalendarError(403, 'No tienes acceso a este calendario.');
    return assignment;
};

const completeConfiguration = async (years) => {
    if (!Array.isArray(years) || !years.length || years.some((year) => !year || !Array.isArray(year.capasStore) || !year.capasStore.length)) {
        throw new CalendarError(400, 'El calendario debe tener al menos un año y una capa de reglas.');
    }
    const draft = new CalendarConfiguration({ añosStore: years });
    await draft.validate(['añosStore']);
    if (new Set(draft.añosStore.map((year) => year.año)).size !== years.length) {
        throw new CalendarError(400, 'El calendario tiene años repetidos.');
    }
    const currentYear = argentinaYear();
    const completion = await completeYears(draft.toObject(), currentYear, { recalculateYears: [currentYear - 1, currentYear, currentYear + 1] });
    return { completion, fingerprint: calendarFingerprint(completion.calendar.añosStore) };
};

const presentCalendar = (assignment, configuration, usageCount) => ({
    ...assignment,
    añosStore: configuration.añosStore,
    configurationRevision: configuration.revision,
    usageCount,
});

const layerLabels = (years) => JSON.stringify(years.map((year) =>
    [year.año, (year.capasStore || []).map((layer) => layer.title)]));

const findReusableAssignment = (configurationId, session) =>
    Calendars.findOne({ ...active, configurationId })
        .select('_id cliente titleStore')
        .session(session || null)
        .lean();

const duplicateConfiguration = async (configuration, cliente, session) => {
    const sameClient = await Calendars.exists({ ...active, cliente, configurationId: configuration._id }).session(session || null);
    if (sameClient) throw new CalendarError(409, 'El cliente ya usa esta configuración de calendario.');
    const duplicate = await findReusableAssignment(configuration._id, session);
    if (duplicate) throw new CalendarError(409, 'Ya existe esta configuración. Podés reutilizarla con un nombre para este cliente.', duplicate);
};

const createCalendarClient = async (req, res) => {
    const name = typeof req.body.name === 'string' ? req.body.name.normalize('NFKC').replace(/\s+/g, ' ').trim() : '';
    const nameKey = clientNameKey(name);
    if (!name || name.length > 100 || ['all', 'clients', '.', '..'].includes(nameKey)) {
        return res.status(400).json({ ok: false, msg: 'Ingresá un nombre de cliente válido de hasta 100 caracteres.' });
    }
    try {
        await withAuditTransaction(async (session) => {
            await CalendarClient.create([{ _id: name, nameKey }], { session });
            await writeAudit(req, { action: 'calendar.client.create', entity: 'calendar-client', entityId: name, summary: `Creó el cliente ${name}` }, session);
        });
        res.status(201).json({ ok: true, client: name });
    } catch (error) {
        if (error.code === 11000) return res.status(409).json({ ok: false, msg: 'Ya existe un cliente con ese nombre.' });
        return handleError(res, error, 'No se pudo crear el cliente.');
    }
};

const getCalendarClients = async (_req, res) => {
    try {
        const clients = (await CalendarClient.distinct('_id'))
            .sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' }));
        res.json({ ok: true, clients });
    } catch (error) {
        handleError(res, error, 'No se pudieron obtener los clientes.');
    }
};

const createCalendar = async (req, res) => {
    let fingerprint;
    const cliente = typeof req.body.cliente === 'string' ? req.body.cliente.trim() : req.user.name;
    try {
        const titleStore = calendarTitle(req.body.titleStore);
        const _id = typeof req.body._id === 'string' && req.body._id ? req.body._id : randomUUID();
        const prepared = await completeConfiguration(req.body.añosStore);
        const { completion } = prepared;
        fingerprint = prepared.fingerprint;
        const calendar = await withAuditTransaction(async (session) => {
            await lockClient(cliente, session);
            await ensureAvailableTitle(cliente, titleStore, session);
            let configuration = await CalendarConfiguration.findOne({ fingerprint }).session(session);
            if (configuration) {
                await duplicateConfiguration(configuration, cliente, session);
            } else {
                [configuration] = await CalendarConfiguration.create([{ fingerprint, añosStore: completion.calendar.añosStore }], { session });
            }
            const [assignment] = await Calendars.create([{ _id, cliente, titleStore, configurationId: configuration._id, updatedBy: req.uid }], { session });
            await writeAudit(req, {
                action: 'calendar.create', entity: 'calendar', entityId: _id, summary: `Creó el calendario ${titleStore}`,
                metadata: { cliente, configuration: configuration.añosStore },
            }, session);
            if (completion.changed) await writeSystemMaintenanceAudit(assignment, completion, 'calendar_create', session);
            return presentCalendar(assignment.toJSON(), configuration, 1);
        });
        res.status(201).json({ ok: true, calendar });
    } catch (error) {
        if (error.keyPattern?.fingerprint) {
            try {
                const configuration = await CalendarConfiguration.findOne({ fingerprint }).lean();
                if (configuration) await duplicateConfiguration(configuration, cliente);
            } catch (duplicateError) {
                return handleError(res, duplicateError, 'No se pudo comprobar si la configuración ya existe.');
            }
        }
        return handleError(res, error, 'No se pudo guardar el calendario.');
    }
};

const linkCalendar = async (req, res) => {
    try {
        const { sourceId, cliente } = req.body;
        const titleStore = calendarTitle(req.body.titleStore);
        if (typeof sourceId !== 'string' || typeof cliente !== 'string') {
            throw new CalendarError(400, 'Seleccioná el calendario original y el cliente de destino.');
        }
        const calendar = await withAuditTransaction(async (session) => {
            await lockClient(cliente, session);
            const source = await getAssignment(req.user, { ...active, _id: sourceId }, session);
            await ensureAvailableConfiguration(cliente, source.configurationId, session);
            await ensureAvailableTitle(cliente, titleStore, session);
            const [assignment] = await Calendars.create([{
                _id: randomUUID(), cliente, titleStore, configurationId: source.configurationId, updatedBy: req.uid,
            }], { session });
            await writeAudit(req, {
                action: 'calendar.link', entity: 'calendar', entityId: assignment._id, summary: `Reutilizó el calendario como ${titleStore}`,
                metadata: { cliente, sourceId, sourceClient: source.cliente, configurationId: source.configurationId },
            }, session);
            return assignment;
        });
        res.status(201).json({ ok: true, calendar });
    } catch (error) {
        handleError(res, error, 'No se pudo reutilizar el calendario.');
    }
};

const updateCalendar = async (req, res) => {
    try {
        const { _id, calendario } = req.body;
        if (typeof _id !== 'string' || !calendario) throw new CalendarError(400, 'Faltan datos del calendario.');
        const titleStore = calendarTitle(calendario.titleStore);
        const prepared = await completeConfiguration(calendario.añosStore);
        const saved = await withAuditTransaction(async (session) => {
            const assignment = await getAssignment(req.user, { ...active, _id }, session);
            await lockClient(assignment.cliente, session);
            const configuration = await CalendarConfiguration.findById(assignment.configurationId).session(session);
            if (!configuration) throw new CalendarError(404, 'No se encontró la configuración.');
            if (calendario.configurationRevision != null && calendario.configurationRevision !== configuration.revision) {
                throw new CalendarError(409, 'La configuración cambió. Volvé a abrir el calendario antes de guardar.');
            }
            if (titleStore !== assignment.titleStore) await ensureAvailableTitle(assignment.cliente, titleStore, session, _id);
            const now = new Date();
            const changes = {};
            if (titleStore !== assignment.titleStore) changes.titleStore = { before: assignment.titleStore, after: titleStore };
            const rulesChanged = prepared.fingerprint !== configuration.fingerprint;
            const labelsChanged = layerLabels(prepared.completion.calendar.añosStore) !== layerLabels(configuration.añosStore);
            if (rulesChanged || labelsChanged) {
                if (rulesChanged && await CalendarConfiguration.exists({ fingerprint: prepared.fingerprint }).session(session)) {
                    throw new CalendarError(409, 'Ya existe un calendario con esta configuración. Podés reutilizarlo desde el monitor.');
                }
                changes.añosStore = { before: configuration.añosStore.toObject(), after: prepared.completion.calendar.añosStore };
                configuration.añosStore = prepared.completion.calendar.añosStore;
                configuration.fingerprint = prepared.fingerprint;
                configuration.revision += 1;
                await configuration.save({ session });
                await Calendars.updateMany({ ...active, configurationId: configuration._id }, { $set: { fechaActualizacion: now, updatedBy: req.uid } }, { session });
                if (prepared.completion.changed) await writeSystemMaintenanceAudit(assignment, prepared.completion, 'calendar_update', session);
            }
            const updated = await Calendars.findByIdAndUpdate(_id, {
                $set: { titleStore, fechaActualizacion: now, updatedBy: req.uid },
            }, { new: true, runValidators: true, session }).lean();
            const usageCount = await Calendars.countDocuments({ ...active, configurationId: configuration._id }).session(session);
            await writeAudit(req, {
                action: 'calendar.update', entity: 'calendar', entityId: _id, summary: `Actualizó el calendario ${titleStore}`,
                metadata: { cliente: assignment.cliente, configurationId: configuration._id, usageCount, changes },
            }, session);
            return presentCalendar(updated, configuration, usageCount);
        });
        res.json({ ok: true, calendar: saved });
    } catch (error) {
        handleError(res, error, 'No se pudo actualizar el calendario.');
    }
};

const getCalendars = async (req, res) => {
    try {
        const owners = await getAccessibleCalendarOwners(req.user);
        const cliente = req.params.user;
        if (owners !== null && !owners.includes(cliente)) throw new CalendarError(403, 'No tienes acceso a esos calendarios.');
        const skip = Math.min(1000000, Math.max(0, Number.parseInt(req.query.skip, 10) || 0));
        const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 48));
        const search = String(req.query.search || '').trim();
        const filter = { ...active };
        if (cliente !== 'all') filter.cliente = cliente;
        if (search) {
            const escapedSearch = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            filter.titleStore = { $regex: escapedSearch, $options: 'i' };
        }
        const [total, calendars] = await Promise.all([
            Calendars.countDocuments(filter),
            Calendars.find(filter).select('_id titleStore fechaActualizacion cliente configurationId')
                .sort({ titleStore: 1, _id: 1 }).skip(skip).limit(limit).lean(),
        ]);
        await writeAudit(req, { action: 'calendar.list', entity: 'calendar', summary: 'Consultó calendarios', metadata: { cliente, count: calendars.length } });
        res.json({ ok: true, calendars, pagination: { skip, limit, total, hasMore: skip + calendars.length < total } });
    } catch (error) {
        handleError(res, error, 'No se pudieron obtener los calendarios.');
    }
};

const getCalendar = async (req, res) => {
    try {
        const assignment = await getAssignment(req.user, { ...active, _id: req.params.id, cliente: req.params.user });
        const { calendar: configuration } = await ensureCalendarYears(assignment, { reason: 'calendar_open' });
        if (!configuration) throw new CalendarError(404, 'No se encontró la configuración.');
        const usageCount = await Calendars.countDocuments({ ...active, configurationId: configuration._id });
        res.json({ ok: true, calendar: presentCalendar(assignment, configuration, usageCount) });
    } catch (error) {
        handleError(res, error, 'No se pudo obtener el calendario.');
    }
};

const deleteCalendar = async (req, res) => {
    try {
        await withAuditTransaction(async (session) => {
            const assignment = await getAssignment(req.user, { ...active, _id: req.params.id }, session);
            await lockClient(assignment.cliente, session);
            await Calendars.updateOne({ _id: assignment._id }, { $set: { deletedAt: new Date(), deletedBy: req.uid } }, { session });
            await writeAudit(req, {
                action: 'calendar.delete', entity: 'calendar', entityId: assignment._id, summary: `Eliminó el calendario ${assignment.titleStore}`,
                metadata: { title: assignment.titleStore, cliente: assignment.cliente },
            }, session);
        });
        res.json({ ok: true, message: 'Calendario eliminado (se puede restaurar).' });
    } catch (error) {
        handleError(res, error, 'No se pudo eliminar el calendario.');
    }
};

const restoreCalendar = async (req, res) => {
    try {
        const assignment = await withAuditTransaction(async (session) => {
            const deleted = await getAssignment(req.user, { _id: req.params.id, deletedAt: { $ne: null } }, session);
            await lockClient(deleted.cliente, session);
            await ensureAvailableTitle(deleted.cliente, deleted.titleStore, session);
            await ensureAvailableConfiguration(deleted.cliente, deleted.configurationId, session);
            const restored = await Calendars.findByIdAndUpdate(deleted._id, {
                $set: { deletedAt: null, deletedBy: null, updatedBy: req.uid },
            }, { new: true, session }).lean();
            await writeAudit(req, {
                action: 'calendar.restore', entity: 'calendar', entityId: restored._id, summary: `Restauró el calendario ${restored.titleStore}`,
                metadata: { cliente: restored.cliente },
            }, session);
            return restored;
        });
        const { calendar: configuration } = await ensureCalendarYears(assignment, { reason: 'calendar_restore' });
        const usageCount = await Calendars.countDocuments({ ...active, configurationId: assignment.configurationId });
        res.json({ ok: true, calendar: presentCalendar(assignment, configuration, usageCount) });
    } catch (error) {
        handleError(res, error, 'No se pudo restaurar el calendario.');
    }
};

module.exports = { createCalendarClient, getCalendarClients, createCalendar, linkCalendar, updateCalendar, getCalendars, getCalendar, deleteCalendar, restoreCalendar };
