const CalendarClient = require('../models/CalendarClient');
const CalendarConfiguration = require('../models/CalendarConfiguration');
const Calendars = require('../models/Calendars');
const { withAuditTransaction } = require('../helpers/audit');
const { calendarFingerprint } = require('./calendar-maintenance');

const clientNameKey = (name) => name.normalize('NFKC').replace(/\s+/g, ' ').trim().toLocaleLowerCase('es');

const initializeCalendarClients = async () => {
    await Promise.all([CalendarClient.init(), CalendarConfiguration.init(), Calendars.init()]);
    const unmigrated = { configurationId: null };
    for await (const item of Calendars.find(unmigrated).sort({ deletedAt: 1, _id: 1 }).lean().cursor()) {
        if (!item.cliente || !item.añosStore) continue;
        // A concurrent server may have inserted the same client or configuration.
        for (let attempt = 0; ; attempt++) {
            try {
                await withAuditTransaction(async (session) => {
                    const calendar = await Calendars.findOne({ ...unmigrated, _id: item._id }).session(session).lean();
                    if (!calendar) return;
                    const nameKey = clientNameKey(calendar.cliente);
                    const matchingClient = await CalendarClient.findOne({ nameKey }).session(session);
                    // Preserve exact customer names from existing records, including case variants.
                    await CalendarClient.updateOne({ _id: calendar.cliente }, {
                        $setOnInsert: matchingClient ? {} : { nameKey },
                    }, { upsert: true, session });
                    const fingerprint = calendarFingerprint(calendar.añosStore);
                    const configuration = await CalendarConfiguration.findOneAndUpdate({ fingerprint }, {
                        $setOnInsert: { añosStore: calendar.añosStore },
                    }, { upsert: true, new: true, session });
                    await Calendars.updateOne({ _id: calendar._id }, {
                        $set: { configurationId: configuration._id },
                        $unset: { añosStore: '' },
                    }, { session });
                });
                break;
            } catch (error) {
                if (error.code !== 11000 || attempt === 2) throw error;
            }
        }
    }
};

module.exports = { clientNameKey, initializeCalendarClients };
