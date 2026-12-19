// Minimal stand-ins so the browser build of pdf.js loads in Node (text extraction only).
if (!globalThis.DOMMatrix) {
  globalThis.DOMMatrix = class DOMMatrix {
    constructor(m) { const a = Array.isArray(m) ? m : [1, 0, 0, 1, 0, 0]; [this.a, this.b, this.c, this.d, this.e, this.f] = a; }
    multiplySelf() { return this; } preMultiplySelf() { return this; } translateSelf() { return this; }
    scaleSelf() { return this; } invertSelf() { return this; } translate() { return new DOMMatrix(); } scale() { return new DOMMatrix(); }
    multiply() { return new DOMMatrix(); } inverse() { return new DOMMatrix(); }
  };
}
if (!globalThis.Path2D) globalThis.Path2D = class Path2D { addPath() {} };
if (!globalThis.ImageData) globalThis.ImageData = class ImageData {};
