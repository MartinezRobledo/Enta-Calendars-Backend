const { Schema, model } = require('mongoose');
const calendarYears = require('./calendar-years');

const CalendariosNewSchema = Schema({
    _id: {
        type: String,
        required: true,
    },
    cliente: {
        type: String,
        required: true,
    },
    titleStore: {
        type: String,
        required: true,
        trim: true, // Elimina espacios en blanco al inicio y al final
    },
    configurationId: { type: Schema.Types.ObjectId, ref: 'CalendarConfiguration', index: true },
    // Kept in the schema so existing documents can be migrated on startup.
    añosStore: { type: calendarYears, default: undefined },
    fechaActualizacion: {
        type: Date,
        default: Date.now
    },
    deletedAt: { type: Date, default: null, index: true },
    deletedBy: { type: Schema.Types.ObjectId, ref: 'Usuario', default: null },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'Usuario', default: null },
});

// Elimina __v del resultado y usa _id como id
CalendariosNewSchema.method('toJSON', function () {
    const { __v, ...object } = this.toObject();
    return object;
});

module.exports = model('Calendarios', CalendariosNewSchema);
