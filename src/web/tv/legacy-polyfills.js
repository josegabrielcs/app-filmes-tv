// Só para as TVs antigas (do Chrome 25 ao 49); entra na frente de tv.legacy.js (src/server/legacy.js).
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

// ---------- Chrome 25 (TV Samsung de 2013) ----------

// Sem flex sem prefixo é um navegador desses: a página rola inteira e as teclas não chegam a ela
// (regras .antiga em legacy-extra.css).
if (typeof document !== 'undefined' && document.documentElement && !('flex' in document.documentElement.style)) {
  document.documentElement.className += ' antiga';
}
if (typeof Element !== 'undefined' && !Element.prototype.closest) {
  Element.prototype.closest = function (selector) {
    var matches = this.matches || this.webkitMatchesSelector;
    for (var el = this; el && el.nodeType === 1; el = el.parentNode) if (matches.call(el, selector)) return el;
    return null;
  };
}
// style.transform sem prefixo: só no Chrome 36.
if (typeof document !== 'undefined' && document.documentElement && typeof CSSStyleDeclaration !== 'undefined' &&
    !('transform' in document.documentElement.style)) {
  Object.defineProperty(CSSStyleDeclaration.prototype, 'transform', {
    configurable: true,
    get: function () { return this.webkitTransform; },
    set: function (v) { this.webkitTransform = v; }
  });
}
if (!Number.isFinite) Number.isFinite = function (v) { return typeof v === 'number' && isFinite(v); };
// classList.toggle(classe, ligar): o WebKit antigo ignora o segundo argumento e só alterna.
if (typeof document !== 'undefined' && document.createElement && typeof DOMTokenList !== 'undefined') (function () {
  var el = document.createElement('i');
  el.classList.toggle('a', false);
  if (!el.classList.contains('a')) return;
  var original = DOMTokenList.prototype.toggle;
  DOMTokenList.prototype.toggle = function (name, on) {
    if (arguments.length < 2) return original.call(this, name);
    if (on) this.add(name); else this.remove(name);
    return !!on;
  };
})();
// Promise (Chrome 32): o que a página usa — new Promise, then, catch, resolve e reject.
if (typeof Promise === 'undefined') (function () {
  function P(executor) {
    this._state = 0; // 0 esperando, 1 cumprida, 2 rejeitada
    this._value = undefined;
    this._waiting = [];
    run(this, executor);
  }
  function run(p, executor) {
    var done = false;
    function once(f) { return function (v) { if (!done) { done = true; f(p, v); } }; }
    var fail = once(reject);
    try { executor(once(resolve), fail); } catch (e) { fail(e); }
  }
  function resolve(p, v) {
    if (v === p) return reject(p, new TypeError('promessa que espera por ela mesma'));
    var then;
    if (v && (typeof v === 'object' || typeof v === 'function')) {
      try { then = v.then; } catch (e) { return reject(p, e); }
      if (typeof then === 'function') return run(p, function (ok, no) { then.call(v, ok, no); });
    }
    settle(p, 1, v);
  }
  function reject(p, e) { settle(p, 2, e); }
  function settle(p, state, value) {
    p._state = state;
    p._value = value;
    var waiting = p._waiting;
    p._waiting = [];
    if (state === 2) setTimeout(function () { // ninguém tratou: avisa como um erro comum (vai para o log do notebook)
      if (!p._handled && window.onerror) window.onerror('promessa: ' + value + ' ' + ((value && value.stack) || ''), '', (value && value.line) || 0);
    }, 0);
    for (var i = 0; i < waiting.length; i++) later(p, waiting[i]);
  }
  function later(p, w) {
    setTimeout(function () {
      var f = p._state === 1 ? w.ok : w.no;
      if (typeof f !== 'function') return p._state === 1 ? w.resolve(p._value) : w.reject(p._value);
      var v;
      try { v = f(p._value); } catch (e) { return w.reject(e); }
      w.resolve(v);
    }, 0);
  }
  P.prototype.then = function (ok, no) {
    var self = this;
    self._handled = true;
    return new P(function (res, rej) {
      var w = { ok: ok, no: no, resolve: res, reject: rej };
      if (self._state) later(self, w); else self._waiting.push(w);
    });
  };
  P.prototype['catch'] = function (no) { return this.then(undefined, no); };
  P.resolve = function (v) { return v instanceof P ? v : new P(function (res) { res(v); }); };
  P.reject = function (e) { return new P(function (_, rej) { rej(e); }); };
  window.Promise = P;
})();
// fetch (Chrome 42): o que a página usa — method, ok, status, headers.get, text e json.
if (typeof window !== 'undefined' && !window.fetch) {
  window.fetch = function (url, opts) {
    return new Promise(function (resolve, reject) {
      var r = new XMLHttpRequest();
      r.open((opts && opts.method) || 'GET', url);
      r.onload = function () {
        resolve({
          ok: r.status >= 200 && r.status < 300,
          status: r.status,
          headers: { get: function (name) { return r.getResponseHeader(name); } },
          text: function () { return Promise.resolve(r.responseText); },
          json: function () { return new Promise(function (ok) { ok(JSON.parse(r.responseText)); }); }
        });
      };
      r.onerror = function () { reject(new TypeError('sem conexão')); };
      r.send();
    });
  };
}
if (typeof window !== 'undefined' && !window.requestAnimationFrame) {
  window.requestAnimationFrame = window.webkitRequestAnimationFrame || function (f) { return setTimeout(function () { f(Date.now()); }, 50); };
}
