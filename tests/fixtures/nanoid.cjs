// Stands in for nanoid, which this repository does not install, when a test loads package server code.
let count = 0;
exports.nanoid = () => `test-id-${++count}`;
