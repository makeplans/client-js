# @makeplans/client

A small JavaScript client for the
[Makeplans public API](https://developer.makeplans.com/guide/public-and-private-api/):
list services, find free times and make bookings straight from a web page. No
API key, no server of your own, no dependencies.

```js
const mp = new Makeplans('youraccount');

const slots = await mp.slots(15, {from: '2026-12-01', to: '2026-12-07'});

const booking = await mp.book({
  service_id: 15,
  booked_from: slots[0].timestamp,
  booked_to: slots[0].timestamp_end,
  person_attributes: {name: 'Kari Nordmann', email: 'kari@example.org'}
});
```

Want a finished booking form instead of writing your own? Use the Makeplans
booking widget (`@makeplans/widget`), which is built on this client.

- [Install](#install)
- [Before you start](#before-you-start)
- [Examples](#examples): [services](#list-the-services) · [free times](#find-free-times) · [a booking](#make-a-booking) · [cancelling](#cancel-a-request) · [errors](#handle-errors) · [events](#events) · [one resource](#times-for-one-resource)
- [Reference](#reference)
- [What it does not do](#what-it-does-not-do)
- [Development](#development)

## Install

**With a script tag.** The page gets `Makeplans` and `MakeplansError` as
globals:

```html
<script src="https://cdn.jsdelivr.net/npm/@makeplans/client@0.1.0/dist/makeplans.js"
        integrity="sha384-Rw+rcn/kcb+BnxI7ySWqLrTnUC4GvNFxpEo0NYuzPjjBiuz0flHdi0r2lV8+VwCm" crossorigin="anonymous"></script>
<script>
  const mp = new Makeplans('youraccount');
</script>
```

Name the exact version and keep the `integrity` value that is listed with each
release: the browser then refuses the file if it is ever not the one released.

**As a module in the browser:**

```html
<script type="module">
  import Makeplans from 'https://cdn.jsdelivr.net/npm/@makeplans/client@0.1.0/src/makeplans.js';
</script>
```

**With npm**, for a bundler or Node 18 and later:

```
npm install @makeplans/client
```

```js
import Makeplans, {MakeplansError} from '@makeplans/client';    // ES modules
const {Makeplans, MakeplansError} = require('@makeplans/client'); // CommonJS
```

TypeScript types are included.

## Before you start

1. **Tell Makeplans where your page is.** In Makeplans, go to
   **Setup → Developer → Embed** and enter your website's address. A browser
   only lets that one address call the API. `https://www.example.com` and
   `https://example.com` count as two different addresses. (Node has no such
   limit.)
2. **Know your account name.** It is the first part of your booking site's
   address: `youraccount` in `youraccount.makeplans.com`.

```js
new Makeplans('youraccount');                   // https://youraccount.makeplans.com
new Makeplans('youraccount.test.makeplans.net'); // a test account
new Makeplans('https://booking.example.com');   // a booking site on your own domain
```

If every request fails with status 0, the embed address in step 1 is the first
thing to check.

## Examples

Runnable versions are in [`examples/`](examples). Open `examples/index.html`
straight from disk after `npm run build`; they use made-up data and send
nothing.

### List the services

```js
const services = await mp.services();

for (const service of services) {
  console.log(service.id, service.title, service.interval + ' min', service.price);
}
```

Answers come unwrapped. Where the API answers `[{"service": {…}}, …]`, you get
`[{…}, …]`, with the API's own attribute names.

### Find free times

```js
// The next seven days. from and to take a Date or 'YYYY-MM-DD'.
const from = new Date();
const to = new Date();
to.setDate(to.getDate() + 7);

const slots = await mp.slots(15, {from, to});

for (const slot of slots) {
  console.log(slot.start.toLocaleString(), slot.free + ' free');
}
```

Each slot has the API's `timestamp` and `timestamp_end` (strings, to send back
when booking) and, added by the client, `start` and `end` as `Date`, for
showing in the visitor's own time zone.

To build a date picker, ask which days have anything free before asking for
the times:

```js
await mp.nextAvailableDate(15);                                  // '2026-12-01', or null
await mp.availableDates(15, {from: '2026-12-01', to: '2026-12-31'}); // ['2026-12-01', '2026-12-02', …]
```

### Make a booking

A booking takes two steps: you send it, then the customer confirms it with a
code that Makeplans sends them by email or SMS.

```js
// 1. Send the booking
const booking = await mp.book({
  service_id: 15,
  booked_from: slot.timestamp,
  booked_to: slot.timestamp_end,
  notes: 'First visit',
  person_attributes: {
    name: 'Kari Nordmann',
    email: 'kari@example.org',
    locale: Makeplans.locale(navigator.language) // the language of the emails
  }
});

// 2. The customer types the code they got
let confirmed = booking;
if (booking.state === 'awaiting_verification') {
  confirmed = await mp.verify(booking.id, code);
}
```

After that, `confirmed.state` tells you what to show:

| `state` | Meaning | What to do |
|---|---|---|
| `confirmed` | The booking is made. | Say so. `mp.calendarUrl(booking.id, booking.token)` is a link to it as a calendar file. |
| `awaiting_payment` | The service must be paid for. | Send the customer to `confirmed.payment_url`. The booking is confirmed when they have paid. |
| `awaiting_confirmation` | The account approves bookings by hand. | Say the request is sent. |

Two things to know:

- **Accounts without verification.** `book()` then confirms the booking by
  itself and resolves in one of the states above, so check `state` as the
  example does rather than always asking for a code.
- **Accounts that verify with a link in an email.** There is no code to type.
  Tell the customer to click the link, and look for the result with
  `mp.booking(booking.id, booking.token)` until its state changes. The
  answer's `expires_at` says how long the customer has.

Keep `booking.token` private to the customer: it gives access to the booking.

### Cancel a request

The three requests for free times take a `signal`. Use it to drop a request
whose answer is no longer wanted, such as when the visitor picks another day
before the first one has answered, or to set a time limit:

```js
let controller;

async function showDay(day) {
  if (controller) controller.abort();      // the previous day's request
  controller = new AbortController();
  try {
    show(await mp.slots(15, {from: day, to: day, signal: controller.signal}));
  } catch (error) {
    if (!error.aborted) throw error;       // cancelled: nothing to show
  }
}

await mp.slots(15, {from, to, signal: AbortSignal.timeout(8000)}); // give up after 8 seconds
```

### Handle errors

Every failed request rejects with a `MakeplansError`.

```js
try {
  await mp.book(details);
} catch (error) {
  if (error.taken) {
    // Someone booked the time first: show the times again
  } else if (error.status === 0) {
    // No answer: the network, or the embed address
  } else {
    showMessage(error.message);     // 'is invalid'
    console.log(error.errors);      // {person: {email: ['is invalid']}}
  }
}
```

| | |
|---|---|
| `error.message` | The API's own words, ready to show. |
| `error.status` | The HTTP status. `0` when there was no answer, `400` for a refused booking or a wrong code, `404` for something that is not there (a browser can report that as `0`). |
| `error.errors` | For a refused booking, the messages by attribute. |
| `error.taken` | `true` when the time is no longer free. |
| `error.aborted` | `true` when the request was cancelled through its `signal`, or the signal timed out. The status is then `0`. |
| `error.booking` | Only on an account without verification, when `book()` made the booking but could not confirm it. The booking exists and holds the time: retry with `mp.verify(error.booking.id, error.booking.verification_code)`, not with `book()`. |

### Events

For services booked as events (classes, courses), list the events and book a
place with `event_id` instead of a time:

```js
const events = await mp.events();       // or mp.events(serviceId)

await mp.book({
  event_id: events[0].id,
  count: 2,
  person_attributes: {name: 'Kari Nordmann', email: 'kari@example.org'}
});
```

### Times for one resource

A service can have several resources: rooms, saunas, members of staff. Each
slot lists the free ones in `available_resources`. To show and book only some:

```js
const staff = await mp.providers(15); // [{resource_id: 10, resource: {id: 10, title: 'Anna'}}, …]

const slots = await mp.slots(15, {from, to, selected_resources: [10]});

await mp.book({service_id: 15, resource_id: 10, booked_from: …, booked_to: …, person_attributes: {…}});
```

Without `resource_id`, Makeplans picks a free resource.

## Reference

### `new Makeplans(account, options)`

- `account`: the account's name, or the address of its booking site.
- `options.fetch`: a function used instead of the global `fetch`, for tests, a
  proxy or made-up data (`examples/fake-api.js` is one).

Every method returns a promise.

### Reading

| Method | Resolves with |
|---|---|
| `services()` | The services. |
| `service(id)` | One service. |
| `providers(serviceId)` | The resources that offer the service. |
| `resources()`, `resource(id)` | The resources, with their opening hours. |
| `categories()` | The categories. |
| `categoryServices(categoryId)` | The services of a category. |
| `events(serviceId?)` | Upcoming events, of all services or one. |
| `event(id)` | One event. |

### Free times

| Method | Resolves with |
|---|---|
| `slots(serviceId, options?)` | The free times. Without `from` and `to`: today's. |
| `availableDates(serviceId, options?)` | The days with a free time, as `'YYYY-MM-DD'`. Without `to`: the rest of the month. |
| `nextAvailableDate(serviceId, options?)` | The first day with a free time within 90 days, or `null`. |

Options:

| | |
|---|---|
| `from`, `to` | A `Date` or `'YYYY-MM-DD'`. A `Date` counts as the day it is where the code runs. |
| `selected_resources` | Only these resources: `[10, 11]` or `'10,11'`. |
| `count` | (`slots` only) Only times with room for this many. |
| `signal` | An `AbortSignal` that cancels the request. See [Cancel a request](#cancel-a-request). |

### Booking

| Method | |
|---|---|
| `book(booking)` | Makes a booking. `booking` has the attributes of [POST /bookings](https://developer.makeplans.com/endpoints/bookings/#public-api): `service_id` or `event_id`, `booked_from`, `booked_to`, `person_attributes` (`name`, and `email` or `phonenumber`), and optionally `resource_id`, `count`, `notes`, `custom_data`, `coupon_code`, `terms_accepted`. Resolves with the booking, including its `token`. |
| `verify(bookingId, code)` | Confirms a booking with the customer's code. Resolves with the booking in its new state. |
| `booking(id, token)` | The booking as it is now. |
| `calendarUrl(id, token)` | Not a request: the address of the booking as an `.ics` file, for a link. |

### Helpers

| | |
|---|---|
| `Makeplans.locales` | The languages a customer can have. The API refuses a booking with any other `locale`. |
| `Makeplans.locale(tag)` | Turns a browser language into one of them: `'en-GB'` → `'en'`, `'no'` → `'nb'`, and `undefined` for a language Makeplans doesn't have. |
| `mp.request(method, path, query, body, signal)` | Any other request to the public API. The answer is not unwrapped. |

## What it does not do

- **The private API.** Changing services, reading customers or other
  people's bookings needs an API key and must be done from a server. This
  client has none of it.
- **Payment.** The public API does not take payments; send the customer to
  `payment_url`.
- **Changing or cancelling a booking.** The public API has no request for
  it.
- **Logged-in customers.** Requests from another website carry no cookies, so
  the API treats every visitor as new.

## Development

```
npm run build   # dist/ from src/makeplans.js
npm test        # builds, then tests
```

No dependencies. `src/makeplans.js` is the whole client, and is what `import`
gets. The build makes `dist/makeplans.js` (for a script tag) and
`dist/makeplans.cjs` (for `require`). `makeplans.d.ts` is written by hand:
change it along with the client. The build copies it to `dist/makeplans.d.cts`,
the types for `require`.

To release: set the version in `package.json` and in the two addresses under
[Install](#install), run `npm run build`, and copy the `integrity` value it
prints into the script tag above. `npm test` fails while the README names
another version or another value than the built file has.

## Licence

MIT. Copyright MakePlans AS.
