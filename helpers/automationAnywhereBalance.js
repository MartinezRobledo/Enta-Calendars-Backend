const isDeepStrictEqual = require('node:util').isDeepStrictEqual;

const scheduleEndpoint = '/v2/schedule/automations';
const resourceMode = 'RUN_ONLY_ON_DEFAULT_DEVICE';
const identifier = (value) => typeof value === 'string' && /^\d{1,20}$/.test(value);
const time = (value) => typeof value === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const recurrenceFields = ['dailyRecurrence', 'weeklyRecurrence', 'monthlyDateRecurrence', 'monthlyWeekDayRecurrence'];

function validBalanceChanges(changes, limit) {
    return Array.isArray(changes) && changes.length > 0 && changes.length <= limit
        && changes.every((item) => item && identifier(item.scheduleId)
            && (item.sourceId === 'unassigned' || identifier(item.sourceId)) && identifier(item.targetId)
            && time(item.startTime) && time(item.originalStartTime)
            && typeof item.updatedOn === 'string' && Number.isFinite(Date.parse(item.updatedOn)))
        && new Set(changes.map(({ scheduleId }) => scheduleId)).size === changes.length;
}

const select = (source, keys) => Object.fromEntries(
    keys.filter((key) => Object.hasOwn(source, key)).map((key) => [key, source[key]]),
);

function editableAutomation(detail) {
    if (isObject(detail?.schedule) && isObject(detail?.deployment)) {
        return { schedule: detail.schedule, deployment: detail.deployment };
    }

    const scheduler = detail?.schedulerResponse;
    const deployment = detail?.scheduleDeploymentResponse;
    if (!isObject(scheduler) || !isObject(deployment)) return null;

    // v2 uses different names in the update request and in the schedule details response.
    return {
        schedule: {
            ...select(scheduler, [
                'status', 'description', 'scheduleType', ...recurrenceFields, 'startDate', 'endDate',
                'timeZone', 'startTime', 'repeatEnabled', 'repeatOccurrence',
                'misfireScheduleConfig', 'scheduleResiliency', 'holidayCalendarIds',
            ]),
            description: scheduler.description ?? deployment.description,
        },
        deployment: {
            ...select(deployment, ['description', 'runElevated', 'hideBotAgentUi', 'unattendedRequest',
                'callbackInfo', 'handleUnexpectedPopups', 'workspaceName']),
            botId: deployment.fileId,
            automationName: deployment.activityName,
            botLabel: deployment.fileLabel,
            botInput: deployment.fileInput,
            automationPriority: deployment.activityPriority,
        },
    };
}

function prepareBalanceChange(change, current, detail, devices) {
    const stale = 'El schedule cambió en Control Room. Actualizá los datos y volvé a calcular el balance.';
    if (!current || current.updatedOn !== change.updatedOn || current.startTime?.slice(0, 5) !== change.originalStartTime) {
        return { error: stale };
    }

    const editable = editableAutomation(detail);
    const schedule = editable?.schedule;
    const deployment = editable?.deployment;
    const unattended = deployment?.unattendedRequest;
    if (!schedule || !deployment || !unattended || String(detail.id) !== change.scheduleId
        || current.taskType !== 'TASKBOT' || current.status !== 'ACTIVE'
        || !['NONE', 'DAILY', 'WEEKLY', 'MONTHLY'].includes(schedule.scheduleType)
        || schedule.scheduleType !== current.scheduleType || schedule.status !== current.status
        || schedule.startTime?.slice(0, 5) !== change.originalStartTime
        || (detail.updatedOn && detail.updatedOn !== current.updatedOn)
        || !schedule.startDate || !schedule.timeZone || !deployment.automationName
        || ['startDate', 'endDate', 'timeZone', ...recurrenceFields].some((key) =>
            !isDeepStrictEqual(schedule[key] || null, current[key] || null))
        || String(deployment.botId) !== String(current.fileId) || deployment.callbackInfo
        || !isDeepStrictEqual((schedule.holidayCalendarIds || []).map(String), (current.holidayCalendarIds || []).map(String))
        || !isDeepStrictEqual(unattended.runAsUserIds?.map(String), current.runAsUserIds?.map(String))) {
        return { error: 'La API no devolvió una configuración de Task Bot que se pueda actualizar conservando sus opciones.' };
    }

    if (current.repeatEnabled || schedule.repeatEnabled) {
        return { error: 'El balance no calcula todas las ejecuciones de los schedules que repiten dentro del día.' };
    }

    if (change.targetId !== change.sourceId) {
        const usersFor = (device) => device?.defaultUsers || [];
        const target = devices.find((device) => String(device.id) === change.targetId);
        const candidates = usersFor(target).filter(({ id }) => id && devices.filter((device) =>
            usersFor(device).some((user) => String(user.id) === String(id))).length === 1);
        const source = devices.find((device) => String(device.id) === change.sourceId);
        if (unattended.deviceUsageType !== resourceMode || unattended.poolIds?.length
            || unattended.runAsUserIds.length !== 1 || !/^CONNECTED/.test(target?.status || '')
            || candidates.length !== 1 || !usersFor(source).some(({ id }) => String(id) === String(unattended.runAsUserIds[0]))) {
            return { error: 'Para mover este schedule, el origen y el destino deben usar un Bot Runner de dispositivo predeterminado, sin pool y con un usuario de destino inequívoco.' };
        }
        unattended.runAsUserIds = [candidates[0].id];
    } else if (!devices.some((device) => String(device.id) === change.targetId)) {
        return { error: 'El recurso del schedule ya no está disponible en Control Room.' };
    }

    schedule.startTime = change.startTime;
    return { payload: editable };
}

function matchesBalanceChange(response, payload, scheduleId) {
    const editable = editableAutomation(response);
    return String(response?.id) === scheduleId
        && editable?.schedule.startTime?.slice(0, 5) === payload.schedule.startTime
        && ['status', 'scheduleType', 'startDate', 'endDate', 'timeZone', ...recurrenceFields].every((key) =>
            isDeepStrictEqual(editable.schedule[key] || null, payload.schedule[key] || null))
        && isDeepStrictEqual((editable.schedule.holidayCalendarIds || []).map(String),
            (payload.schedule.holidayCalendarIds || []).map(String))
        && String(editable.deployment.botId) === String(payload.deployment.botId)
        && isDeepStrictEqual(editable?.deployment.unattendedRequest?.runAsUserIds?.map(String),
            payload.deployment.unattendedRequest.runAsUserIds.map(String));
}

module.exports = { scheduleEndpoint, validBalanceChanges, prepareBalanceChange, matchesBalanceChange };
