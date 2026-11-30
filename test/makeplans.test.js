// The client against a stand-in for fetch. Run with: npm test
import test from 'node:test';
import assert from 'node:assert';
import {createRequire} from 'node:module';
import fs from 'node:fs';
import vm from 'node:vm';
import crypto from 'node:crypto';
import Makeplans, {MakeplansError} from '../src/makeplans.js';

// A client whose fetch answers from `answers` ([status, body] per call) and records the calls
function client(...answers) {
  const calls = [];
  const mp = new Makeplans('example', {fetch: (url, init) => {
    calls.push({url, method: init.method, body: init.body && JSON.parse(init.body)});
    const [status, body] = answers.shift();
    return Promise.resolve({ok: status < 400, status, json: () => Promise.resolve(body)});
  }});
  return {mp, calls};
}

test('an account name becomes the address of its booking site', () => {
  assert.equal(new Makeplans('example').base, 'https://example.makeplans.com');
  assert.equal(new Makeplans('example.makeplans.com').base, 'https://example.makeplans.com');
  assert.equal(new Makeplans('example.test.makeplans.net').base, 'https://example.test.makeplans.net');
  assert.equal(new Makeplans('https://booking.example.org/').base, 'https://booking.example.org');
});

test('slots asks for the days and adds start and end as dates', async () => {
  const {mp, calls} = client([200, [{timestamp: '2026-11-26T09:00:00+01:00', timestamp_end: '2026-11-26T09:30:00+01:00', free: 1}]]);
  const slots = await mp.slots(15, {from: new Date(2026, 10, 26), to: '2026-12-01', selected_resources: [10, 11]});
  assert.equal(calls[0].url, 'https://example.makeplans.com/services/15/slots?from=2026-11-26&to=2026-12-01&selected_resources=10%2C11');
  assert.equal(slots[0].end - slots[0].start, 30 * 60000);
});

test('answers come unwrapped', async () => {
  const {mp} = client([200, [{service: {id: 1}}, {service: {id: 2}}]]);
  assert.deepEqual((await mp.services()).map(service => service.id), [1, 2]);
});

test('dates come as plain strings', async () => {
  const {mp, calls} = client([200, [{available_date: {date: '2026-12-01'}}]], [200, [{available_date: '2026-12-01'}]], [200, []]);
  assert.deepEqual(await mp.availableDates(15), ['2026-12-01']);
  assert.equal(await mp.nextAvailableDate(15, {from: '2026-11-30'}), '2026-12-01');
  assert.equal(calls[1].url, 'https://example.makeplans.com/services/15/next_available_date?from=2026-11-30');
  assert.equal(await mp.nextAvailableDate(15), null);
});

test('book sends the booking and keeps the token', async () => {
  const {mp, calls} = client([200, {booking: {id: 7, state: 'awaiting_verification', token: 't'}}]);
  const booking = await mp.book({service_id: 15});
  assert.deepEqual(calls[0].body, {booking: {service_id: 15}});
  assert.equal(booking.token, 't');
  assert.equal(calls.length, 1);
});

test('book verifies at once on an account without verification', async () => {
  const {mp, calls} = client([200, {booking: {id: 7, token: 't', verification_code: '42'}}], [200, {booking: {id: 7, state: 'confirmed'}}]);
  const booking = await mp.book({service_id: 15});
  assert.equal(calls[1].url, 'https://example.makeplans.com/bookings/7/verify');
  assert.deepEqual(calls[1].body, {verification_code: '42'});
  assert.equal(booking.state, 'confirmed');
  assert.equal(booking.token, 't');
});

test('book keeps the booking on the error when verifying at once fails', async () => {
  const {mp} = client([200, {booking: {id: 7, token: 't', verification_code: '42'}}], [500, {}]);
  await assert.rejects(mp.book({service_id: 15}), error => error.status === 500 && error.booking.id === 7 && error.booking.token === 't' && error.booking.verification_code === '42');
});

test('a refused booking says the time is taken', async () => {
  const {mp} = client([400, {base: ['Not available at selected time.']}]);
  await assert.rejects(mp.book({}), error => error instanceof MakeplansError && error.taken && error.message === 'Not available at selected time.');
});

test('a refused booking carries the errors by attribute', async () => {
  const {mp} = client([400, {person: {email: ['is invalid']}}]);
  await assert.rejects(mp.book({}), error => !error.taken && error.errors.person.email[0] === 'is invalid' && error.message === 'is invalid');
});

test('a wrong code is an error with a description and no attribute errors', async () => {
  const {mp} = client([400, {error: {description: 'Incorrect code'}}]);
  await assert.rejects(mp.verify(7, '000000'), error => error.status === 400 && !error.taken && error.message === 'Incorrect code');
});

test('no answer is status 0', async () => {
  const mp = new Makeplans('example', {fetch: () => Promise.reject(new TypeError('Failed to fetch'))});
  await assert.rejects(mp.services(), error => error.status === 0);
});

test('an answer that is not JSON is an error, also with status 200', async () => {
  const mp = new Makeplans('example', {fetch: () => Promise.resolve({ok: true, status: 200, json: () => Promise.reject(new SyntaxError('Unexpected token <'))})});
  await assert.rejects(mp.slots(15), error => error instanceof MakeplansError && error.status === 200 && /not JSON/.test(error.message));
  const failing = new Makeplans('example', {fetch: () => Promise.resolve({ok: false, status: 502, json: () => Promise.reject(new SyntaxError('Unexpected token <'))})});
  await assert.rejects(failing.services(), error => error instanceof MakeplansError && error.status === 502 && error.message === 'Request failed (502)');
});

test('a signal cancels the request and stays out of the query', async () => {
  const seen = [];
  const mp = new Makeplans('example', {fetch: (url, init) => {
    seen.push({url, signal: init.signal});
    return new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason)));
  }});
  const controller = new AbortController();
  const pending = mp.slots(15, {from: '2026-12-01', signal: controller.signal});
  controller.abort();
  await assert.rejects(pending, error => error instanceof MakeplansError && error.aborted && error.status === 0);
  assert.equal(seen[0].url, 'https://example.makeplans.com/services/15/slots?from=2026-12-01');
  assert.equal(seen[0].signal, controller.signal);

  const down = new Makeplans('example', {fetch: () => Promise.reject(new TypeError('Failed to fetch'))});
  await assert.rejects(down.nextAvailableDate(15, {signal: new AbortController().signal}), error => error.status === 0 && !error.aborted);
});

test('an id cannot change the path', async () => {
  const {mp, calls} = client([200, {service: {id: 15}}], [200, {booking: {id: 7}}]);
  await mp.service('15/../../bookings/7?x=');
  assert.equal(calls[0].url, 'https://example.makeplans.com/services/15%2F..%2F..%2Fbookings%2F7%3Fx%3D');
  await mp.verify('7/../8', '42');
  assert.equal(calls[1].url, 'https://example.makeplans.com/bookings/7%2F..%2F8/verify');
  assert.equal(mp.calendarUrl('7#', 't'), 'https://example.makeplans.com/bookings/7%23/calendar.ics?token=t');
});

test('an error message leaves out the query, which can hold a token', async () => {
  const down = new Makeplans('example', {fetch: () => Promise.reject(new TypeError('Failed to fetch'))});
  await assert.rejects(down.booking(7, 'secret-token'), error => /example\.makeplans\.com\/bookings\/7\./.test(error.message) && !/secret-token|\?/.test(error.message));
  const page = new Makeplans('example', {fetch: () => Promise.resolve({ok: true, status: 200, json: () => Promise.reject(new SyntaxError('<'))})});
  await assert.rejects(page.booking(7, 'secret-token'), error => /bookings\/7 was not JSON/.test(error.message) && !/secret-token/.test(error.message));
});

test('locale keeps only languages the API has', () => {
  assert.equal(Makeplans.locale('en-US'), 'en');
  assert.equal(Makeplans.locale('no'), 'nb');
  assert.equal(Makeplans.locale('ar'), undefined);
});

test('calendarUrl is the booking as a calendar file', () => {
  assert.equal(new Makeplans('example').calendarUrl(7, 'a b'), 'https://example.makeplans.com/bookings/7/calendar.ics?token=a%20b');
});

test('the built files give the same client to require() and to a <script>', () => {
  const required = createRequire(import.meta.url)('../dist/makeplans.cjs');
  assert.equal(new required('example').base, 'https://example.makeplans.com');
  assert.equal(typeof required.MakeplansError, 'function');

  const page = vm.createContext({});
  vm.runInContext(fs.readFileSync(new URL('../dist/makeplans.js', import.meta.url), 'utf8'), page);
  assert.equal(vm.runInContext('new Makeplans("example").base', page), 'https://example.makeplans.com');
  assert.equal(vm.runInContext('typeof MakeplansError', page), 'function');
});

test('the README names the version and the integrity value of the built file', () => {
  const read = name => fs.readFileSync(new URL('../' + name, import.meta.url), 'utf8');
  const readme = read('README.md');
  const version = JSON.parse(read('package.json')).version;
  const integrity = 'sha384-' + crypto.createHash('sha384').update(read('dist/makeplans.js')).digest('base64');
  assert.ok(readme.includes('@makeplans/client@' + version + '/dist/makeplans.js'), 'the script tag names version ' + version);
  assert.ok(readme.includes('@makeplans/client@' + version + '/src/makeplans.js'), 'the module import names version ' + version);
  assert.ok(readme.includes('integrity="' + integrity + '"'), 'the script tag has ' + integrity);
});
