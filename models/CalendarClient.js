const { Schema, model } = require('mongoose');

const schema = new Schema({
    _id: String,
    nameKey: { type: String, unique: true, sparse: true },
    revision: { type: Number, default: 0 },
});

module.exports = model('CalendarClient', schema);
