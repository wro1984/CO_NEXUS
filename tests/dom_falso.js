// DOM mínimo para carregar o b2c.js no Node e testar `montar`/`calc` sem navegador (a tela em si é testada à mão e pelo e2e).
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { webcrypto } = require('crypto');

function el() {
  const e = {
    hidden: false, disabled: false, innerHTML: '', textContent: '', href: '', className: '', dataset: {}, style: {},
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    addEventListener() {}, removeEventListener() {}, appendChild() {}, remove() {}, setAttribute() {}, getAttribute() { return null; },
    querySelector() { return el(); }, querySelectorAll() { return []; }, getBoundingClientRect() { return { top: 0 }; }, scrollIntoView() {}
  };
  return e;
}

// carrega config.js + cripto.js + b2c.js numa janela de mentira e devolve a janela
function carregarB2C({ search = '' } = {}) {
  const w = {};
  const doc = Object.assign(el(), { body: el(), head: el(), hidden: false, readyState: 'complete', getElementById: () => el(), createElement: () => el(),
    querySelector: () => el(), querySelectorAll: () => [] });
  Object.assign(w, {
    window: w, document: doc, location: { search, protocol: 'https:', href: 'https://exemplo.invalido/CO_NEXUS/index.html' },
    history: { pushState() {}, replaceState() {}, go() {} }, navigator: {}, localStorage: { getItem: () => null, setItem() {} },
    addEventListener() {}, scrollTo() {}, setTimeout, clearTimeout, atob: s => Buffer.from(s, 'base64').toString('binary'),
    TextDecoder, TextEncoder, URL, URLSearchParams, crypto: webcrypto, console, Uint8Array, Uint16Array, Uint32Array, Int8Array, Float64Array,
    Math, Set, Map, JSON, Date, Number, String, Object, Array, Promise, Error, isFinite, parseInt, Intl
  });
  w.parent = w;
  vm.createContext(w);
  for (const f of ['config.js', 'cripto.js', 'b2c.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, '..', f), 'utf8'), w, { filename: f });
  return w;
}
module.exports = { carregarB2C };
