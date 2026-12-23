const { Router } = require('express');
const { validarJWT } = require('../middlewares/validar-jwt');
const { requireRole } = require('../middlewares/require-role');
const { listCountries, createCountry, getCountryYear, saveCountryYear, obtenerFeriados, obtenerUltimoAño } = require('../controllers/holidays');

const router = Router();
router.use(validarJWT);

// Consumidores existentes: último año configurado y feriados de Argentina por año.
router.get('/last', obtenerUltimoAño);
router.get('/:id(\\d+)', obtenerFeriados);

const canManageHolidays = requireRole('gerente', 'lider');
router.get('/countries', canManageHolidays, listCountries);
router.post('/countries', requireRole('gerente'), createCountry);
router.get('/country/:countryCode/:year(\\d{4})', canManageHolidays, getCountryYear);
router.put('/country/:countryCode/:year(\\d{4})', canManageHolidays, saveCountryYear);

module.exports = router;
