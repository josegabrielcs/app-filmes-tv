// Só para a TV antiga (Chrome 49); entra na frente de tv.legacy.js (src/server/legacy.js).
// ES5 de propósito. Cada complemento só entra se faltar.
if (!String.prototype.padStart) {
  String.prototype.padStart = function (len, fill) {
    var s = String(this);
    fill = fill === undefined ? ' ' : String(fill);
    if (s.length >= len || !fill) return s;
    var pad = '';
    while (pad.length < len - s.length) pad += fill;
    return pad.slice(0, len - s.length) + s;
  };
}
if (typeof NodeList !== 'undefined' && NodeList.prototype && !NodeList.prototype.forEach) {
  NodeList.prototype.forEach = Array.prototype.forEach;
}
