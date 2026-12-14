export type Scenario = {
  name: string;
  title: string;
  criteria: string;
  scope: string[];
  files: Record<string, string>;
  visible: string;
  hidden: string;
};
export const scenarios: Scenario[] = [
  {
    name: 'singular',
    title: 'Fix the file count label',
    scope: ['src/format.cjs'],
    criteria:
      'In src/format.cjs, label(1) must return "1 file". Keep the plural for all other integers. Preserve the exports and tests.',
    files: { 'src/format.cjs': "exports.label = n => n + ' files'\\n".replace('\\n', '\n') },
    visible:
      "const {label}=require('../src/format.cjs'); assert.equal(label(2),'2 files'); assert.equal(label(1),'1 file')",
    hidden:
      "const {label}=require('./src/format.cjs'); for(const n of [1,0,2,23,-1,1000])assert.equal(label(n), n+(n===1?' file':' files'))",
  },
  {
    name: 'routing',
    title: 'Reconcile two address book views',
    scope: ['src/index.cjs', 'src/lookup.cjs', 'src/list.cjs', 'src/normalize.cjs'],
    criteria:
      'Both exports of src/index.cjs must compare emails case-insensitively and ignore surrounding whitespace. lookup returns the first matching valid contact or null. unique keeps the first contact per valid email in original order. A valid email is a nonempty string after trimming. Ignore null contacts and missing addresses. Keep inputs, tests and public API unchanged. Share normalisation.',
    files: {
      'src/index.cjs':
        "exports.lookup = require('./lookup.cjs')\nexports.unique = require('./list.cjs')\n",
      'src/lookup.cjs':
        'module.exports = (people, email) => people.find(person => person.email === email)\n',
      'src/list.cjs':
        'module.exports = people => Array.from(new Map(people.map(person => [person.email,person])).values())\n',
      'src/normalize.cjs': 'module.exports = email => email.trim()\n',
      'README.md': 'Contacts are returned as original objects. The public entry point is src/index.cjs.',
    },
    visible:
      "const {lookup,unique}=require('../src/index.cjs'); const people=[{email:'A@A'},{email:' a@a '}]; assert.equal(lookup(people,'a@a'),people[0]); assert.equal(unique(people).length,1)",
    hidden:
      "const {lookup,unique}=require('./src/index.cjs'); const a=Object.freeze({email:' A @b '}),b=Object.freeze({email:'1'}),p=Object.freeze([null,a,{},b,{email:'a @B'},null,{email:5},{email:'  '}]);assert.deepEqual(unique(p),[a,b]);assert.equal(unique(p)[0],a);assert.equal(lookup(p,'a @B '),a);for(const email of [null,' ',undefined,'absent',4])assert.equal(lookup(p,email),null);assert.equal(lookup(p,' 1'),b)",
  },
  {
    name: 'limits',
    title: 'Bound search result pagination',
    scope: ['lib/page.cjs'],
    criteria:
      'In lib/page.cjs, page(items, offset, limit) must return a copy of the requested slice. Use 0 for negative or non-integer offsets, 20 for missing or non-integer limits and clamp integer limits to 0–100 inclusive. Preserve the source array, signature and tests.',
    files: {
      'lib/page.cjs': 'exports.page = (items, offset, limit) => items.splice(offset, limit || 20)\n',
    },
    visible:
      "const {page}=require('../lib/page.cjs');const rows=[1,2,3];assert.deepEqual(page(rows,1,1),[2]);assert.equal(rows.length,3);assert.deepEqual(page(rows,0,0),[])",
    hidden:
      "const {page}=require('./lib/page.cjs');const rows=Object.freeze(Array.from({length:123},(_,i)=>i));for(const i of [undefined,0,2,-1,1.4,'1',120])for(const n of [undefined,0,-1,'1',1,21,1.5,NaN,Infinity,130]){const k=Number.isInteger(i)&&i>=0?i:0,l=Number.isInteger(n)?Math.min(100,Math.max(0,n)):20;assert.deepEqual(page(rows,i,n),rows.slice(k,k+l));}",
  },
];
