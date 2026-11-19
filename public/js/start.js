import { $, anmeldungPruefen, rahmen } from './core.js';

const { profil } = await anmeldungPruefen();
rahmen(profil, 'start');

const vorname = (profil.full_name || '').split(' ')[0];
$('#gruss').textContent = vorname ? `Hallo ${vorname}` : 'Hallo';
$('#adminHinweis').hidden = profil.role !== 'admin';
$('#inhalt').hidden = false;
