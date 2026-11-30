// Builds dist/ from src/makeplans.js (node build.js). No dependencies.
//
//   makeplans.js   for a <script> tag: sets the globals Makeplans and MakeplansError
//   makeplans.cjs  for require()
//   makeplans.d.cts  the types for require(): makeplans.d.ts as it is, under the
//                    name that tells TypeScript it describes a CommonJS file
//
// import uses src/makeplans.js as it is.
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
const code = fs.readFileSync(path.join(root, 'src/makeplans.js'), 'utf8')
  .replace(/^export default .*\n/m, '')
  .replace(/^export /gm, '');
const banner = '/* @makeplans/client ' + version + ' | MIT | https://developer.makeplans.com */\n';

const files = {
  'makeplans.js': banner + '(function() {\n' + code + '\nglobalThis.Makeplans = Makeplans;\nglobalThis.MakeplansError = MakeplansError;\n})();\n',
  'makeplans.cjs': banner + code + '\nmodule.exports = Makeplans;\nmodule.exports.default = Makeplans;\nmodule.exports.Makeplans = Makeplans;\nmodule.exports.MakeplansError = MakeplansError;\n'
};

fs.mkdirSync(path.join(root, 'dist'), {recursive: true});
for (const name in files) {
  fs.writeFileSync(path.join(root, 'dist', name), files[name]);
  console.log(name, (files[name].length / 1024).toFixed(1) + ' kB');
}
// The integrity value for the <script> tag in the README. A test fails when the two differ.
console.log('integrity sha384-' + crypto.createHash('sha384').update(files['makeplans.js']).digest('base64'));
fs.copyFileSync(path.join(root, 'makeplans.d.ts'), path.join(root, 'dist/makeplans.d.cts'));
console.log('makeplans.d.cts');
