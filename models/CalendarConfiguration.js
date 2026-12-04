const { Schema, model } = require('mongoose');
const calendarYears = require('./calendar-years');

const schema = new Schema({
    fingerprint: { type: String, required: true, unique: true },
    añosStore: { type: calendarYears, required: true },
    revision: { type: Number, default: 0 },
});

module.exports = model('CalendarConfiguration', schema);
