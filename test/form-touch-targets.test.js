'use strict';
// The review form's controls are 44 px on a touch screen (12-09, UI note #429: How you know it, Title and Post review
// measured 39, 41 and 38 px).
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'css', 'reviews.css'), 'utf8');
assert.match(css, /@media \(pointer: coarse\) \{ \.rv-form :is\(input\[type=text\], input\[type=url\], input\[type=search\], select, button\) \{ min-height: 44px; box-sizing: border-box; \} \}/);
console.log('form-touch-targets: the review form\'s controls are 44 px on a touch screen: passed');
