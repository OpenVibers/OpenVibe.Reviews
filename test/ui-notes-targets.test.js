'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'css', 'reviews.css'), 'utf8');
assert.match(css, /main ul li > a \+ \.rv-muted \{ display: block;/);
console.log('Reviews category rows: the address sits on its own line under the name');
