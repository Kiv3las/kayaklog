// Expo Router 56 uses query-string 7, which calls require('decode-uri-component')
// as a function. The patched decoder ships as an ES module.
module.exports = require('decode-uri-component-esm').default;
