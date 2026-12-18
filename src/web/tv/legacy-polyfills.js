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
// Element.scrollTo({ top }) (quadro de legendas): só chegou no Chrome 61.
if (typeof Element !== 'undefined' && !Element.prototype.scrollTo) {
  Element.prototype.scrollTo = function (opts, y) {
    if (opts && typeof opts === 'object') { if (opts.top !== undefined) this.scrollTop = opts.top; }
    else if (y !== undefined) this.scrollTop = y;
  };
}
// scrollIntoView({ block: 'nearest' }) (destaque da lista): o Chrome 49 lê o objeto como `true` e
// joga a capa para o alto, cortando a borda azul. Com objeto, rola só o necessário dentro da caixa
// que rola, deixando uma folga para a borda.
if (typeof Element !== 'undefined') (function () {
  var original = Element.prototype.scrollIntoView;
  Element.prototype.scrollIntoView = function (arg) {
    if (!arg || typeof arg !== 'object') return original.apply(this, arguments);
    var box = this.parentNode;
    while (box && box.nodeType === 1) {
      var o = getComputedStyle(box).overflowY;
      if ((o === 'auto' || o === 'scroll') && box.scrollHeight > box.clientHeight) break;
      box = box.parentNode;
    }
    if (!box || box.nodeType !== 1) return original.call(this, false);
    var r = this.getBoundingClientRect();
    var b = box.getBoundingClientRect();
    var gap = Math.round(window.innerHeight * 0.03);
    if (r.top < b.top + gap) box.scrollTop -= b.top + gap - r.top;
    else if (r.bottom > b.bottom - gap) box.scrollTop += r.bottom - (b.bottom - gap);
  };
})();
