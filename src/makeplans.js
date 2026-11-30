// Client for the Makeplans public API (https://developer.makeplans.com): the
// requests that need no API key, so they can be made from a web page.
//
//   const mp = new Makeplans('youraccount');
//   const slots = await mp.slots(15, {from: '2026-11-24', to: '2026-12-08'});
//   const booking = await mp.book({service_id: 15, booked_from: slots[0].timestamp, booked_to: slots[0].timestamp_end,
//                                  person_attributes: {name: 'Harald', email: 'harald@example.org'}});
//
// Every method returns a promise. Answers come unwrapped ({service: {…}}
// becomes {…}), with the API's own attribute names. A failed request rejects
// with a MakeplansError.
//
// A browser only lets a page call the API when the page's address is the
// embed URL of the account (Setup → Developer → Embed).

// An id as one part of a path: 15 → '15', '15/../x' → '15%2F..%2Fx'
function part(id) {
  return encodeURIComponent(id);
}

export class MakeplansError extends Error {
  // status: the HTTP status, 0 when no answer could be read.
  // errors: the API's messages by attribute, for a refused booking.
  constructor(message, status, errors) {
    super(message);
    this.name = 'MakeplansError';
    this.status = status;
    this.errors = errors || {};
    // Errors on the booking as a whole. In practice: the time is no longer free.
    this.taken = status === 400 && !!this.errors.base;
    // The request was cancelled through its signal, or the signal timed out.
    this.aborted = false;
  }
}

export class Makeplans {
  // account: the account's name ('youraccount', for youraccount.makeplans.com)
  // or the full address of its booking site.
  // options.fetch replaces the global fetch, for tests, proxies and dummy data
  constructor(account, options) {
    var base = String(account || '').replace(/\/+$/, '');
    if (!/^https?:\/\//.test(base)) base = 'https://' + base + (base.indexOf('.') < 0 ? '.makeplans.com' : '');
    this.base = base;
    this.fetch = (options && options.fetch) || function(url, init) { return fetch(url, init); };
  }

  // signal: an AbortSignal that cancels the request (AbortSignal.timeout(8000)
  // for a time limit). It then rejects with error.aborted.
  request(method, path, query, body, signal) {
    var url = this.base + path;
    // For error messages: the query can hold a booking's token, and messages get shown and logged
    var address = url;
    var pairs = Object.keys(query || {}).filter(function(key) {
      return query[key] !== undefined && query[key] !== null && query[key] !== '';
    }).map(function(key) {
      return encodeURIComponent(key) + '=' + encodeURIComponent(query[key]);
    });
    if (pairs.length) url += '?' + pairs.join('&');

    var init = {method: method, headers: {Accept: 'application/json'}};
    if (signal) init.signal = signal;
    if (body) {
      init.headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(body);
    }

    var unanswered = function(cause) {
      var aborted = !!(signal && signal.aborted);
      var error = new MakeplansError(aborted ? 'The request was cancelled or timed out.' : 'No answer from ' + address + '. The network is down, the address is wrong, or (in a browser) this page is not the embed URL of the account.', 0);
      error.cause = cause;
      error.aborted = aborted;
      throw error;
    };

    return this.fetch(url, init).then(function(response) {
      return response.json().then(null, function(cause) {
        // Cancelled while the answer was being read
        if (signal && signal.aborted) unanswered(cause);
        return undefined;
      }).then(function(data) {
        if (response.ok && data !== undefined) return data;
        if (response.ok) throw new MakeplansError('The answer from ' + address + ' was not JSON. Is the account name or address right?', response.status);
        var described = data && data.error && data.error.description;
        var errors = described || !data || typeof data !== 'object' ? {} : data;
        throw new MakeplansError(described || Makeplans.messages(errors).join(' ') || 'Request failed (' + response.status + ')', response.status, errors);
      });
    }, unanswered);
  }

  // {a: ['x'], person: {email: ['y']}} → ['x', 'y']
  static messages(errors) {
    return Object.keys(errors).reduce(function(all, key) {
      var value = errors[key];
      return all.concat(Array.isArray(value) ? value : (value && typeof value === 'object' ? Makeplans.messages(value) : [value]));
    }, []);
  }

  // {service: {…}} → {…}, and the same for each item of a list
  static unwrap(data) {
    if (Array.isArray(data)) return data.map(Makeplans.unwrap);
    var keys = data && typeof data === 'object' ? Object.keys(data) : [];
    var inner = keys.length === 1 && data[keys[0]];
    return inner && typeof inner === 'object' && !Array.isArray(inner) ? inner : data;
  }

  // The languages a customer can have (person_attributes.locale); the API
  // refuses a booking with any other
  static locales = ['cs', 'da', 'de', 'en', 'es', 'fr', 'he', 'it', 'lt', 'lv', 'ms', 'nl', 'nb', 'pl', 'pt', 'ru', 'sl', 'sq', 'sv'];

  // 'en-GB' → 'en', 'no' → 'nb', and undefined for a language the API doesn't have
  static locale(tag) {
    var lang = String(tag || '').toLowerCase().split('-')[0];
    if (lang === 'no' || lang === 'nn') lang = 'nb';
    return Makeplans.locales.indexOf(lang) >= 0 ? lang : undefined;
  }

  // A Date → 'YYYY-MM-DD', the day it is where the code runs
  static day(value) {
    if (!(value instanceof Date)) return value;
    return value.getFullYear() + '-' + ('0' + (value.getMonth() + 1)).slice(-2) + '-' + ('0' + value.getDate()).slice(-2);
  }

  get(path, query, signal) {
    return this.request('GET', path, query, null, signal).then(Makeplans.unwrap);
  }

  // from and to: a Date or 'YYYY-MM-DD'. selected_resources: '10,11' or [10, 11].
  // signal is for the request, not the query.
  range(options) {
    var query = Object.assign({}, options);
    delete query.signal;
    query.from = Makeplans.day(query.from);
    query.to = Makeplans.day(query.to);
    if (Array.isArray(query.selected_resources)) query.selected_resources = query.selected_resources.join(',');
    return query;
  }

  services() { return this.get('/services'); }
  service(id) { return this.get('/services/' + part(id)); }
  // The resources that offer the service
  providers(serviceId) { return this.get('/services/' + part(serviceId) + '/providers'); }
  resources() { return this.get('/resources'); }
  resource(id) { return this.get('/resources/' + part(id)); }
  categories() { return this.get('/categories'); }
  categoryServices(categoryId) { return this.get('/categories/' + part(categoryId) + '/services'); }
  event(id) { return this.get('/events/' + part(id)); }
  // All upcoming events, or those of one service
  events(serviceId) { return this.get((serviceId ? '/services/' + part(serviceId) : '') + '/events'); }

  // options: from, to, selected_resources, count, signal. Without from and to: today.
  // Each slot also gets start and end as Date.
  slots(serviceId, options) {
    return this.get('/services/' + part(serviceId) + '/slots', this.range(options), options && options.signal).then(function(slots) {
      return slots.map(function(slot) {
        return Object.assign({}, slot, {start: new Date(slot.timestamp), end: new Date(slot.timestamp_end)});
      });
    });
  }

  // options: from, to, selected_resources, signal. Without to: the rest of the month.
  // → ['2026-11-24', …]
  availableDates(serviceId, options) {
    return this.get('/services/' + part(serviceId) + '/available_dates', this.range(options), options && options.signal).then(function(dates) {
      return dates.map(function(item) { return item.date; });
    });
  }

  // options: from, selected_resources, signal.
  // → '2026-11-24', or null when nothing is free within 90 days
  nextAvailableDate(serviceId, options) {
    return this.request('GET', '/services/' + part(serviceId) + '/next_available_date', this.range(options), null, options && options.signal).then(function(dates) {
      return (dates && dates[0] && dates[0].available_date) || null;
    });
  }

  // Makes a booking. `booking` has the attributes of POST /bookings:
  // service_id (or event_id), booked_from, booked_to, person_attributes,
  // notes, custom_data, …. Resolves with the booking, which has `state` and
  // the `token` that booking() needs. On an account without verification the
  // booking is verified at once; otherwise its state is
  // 'awaiting_verification' until verify() or the link in the email.
  // Rejects with error.taken when the time is no longer free.
  book(booking) {
    var self = this;
    return this.request('POST', '/bookings', null, {booking: booking}).then(Makeplans.unwrap).then(function(created) {
      if (!created.verification_code) return created;
      return self.verify(created.id, created.verification_code).then(function(verified) {
        return Object.assign({token: created.token}, verified);
      }, function(error) {
        // The booking exists: retry with verify(error.booking.id, error.booking.verification_code)
        error.booking = created;
        throw error;
      });
    });
  }

  // code: what the customer got by email or SMS. Resolves with the booking in
  // its new state: 'confirmed', 'awaiting_confirmation' or 'awaiting_payment'
  // (then with payment_url, where the customer pays).
  verify(bookingId, code) {
    return this.request('PUT', '/bookings/' + part(bookingId) + '/verify', null, {verification_code: code}).then(Makeplans.unwrap);
  }

  booking(id, token) {
    return this.get('/bookings/' + part(id), {token: token});
  }

  // The address of the booking as a calendar file (.ics), for a link the
  // customer clicks: it downloads, so no request is made from the page
  calendarUrl(id, token) {
    return this.base + '/bookings/' + part(id) + '/calendar.ics?token=' + encodeURIComponent(token);
  }
}

export default Makeplans;
