// The free times of the next seven days, per service, from Node (18 or later).
//
//   node examples/node.js                 made-up data
//   node examples/node.js youraccount     a real account
//
// Outside a browser there is no embed URL to set: any machine can read the
// public API.
import Makeplans from '../src/makeplans.js';
import './fake-api.js';

const account = process.argv[2];
const mp = account ? new Makeplans(account) : new Makeplans('example', {fetch: fakeFetch});

const from = new Date();
const to = new Date();
to.setDate(to.getDate() + 7);
const time = new Intl.DateTimeFormat('en', {weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit'});

try {
  for (const service of await mp.services()) {
    const slots = await mp.slots(service.id, {from, to});
    console.log(`\n${service.title} (${service.interval} min): ${slots.length} free times`);
    for (const slot of slots.slice(0, 5)) console.log('  ' + time.format(slot.start));
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
