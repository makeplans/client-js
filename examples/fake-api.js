// A stand-in for the Makeplans API, so the examples run without an account:
//
//   new Makeplans('example', {fetch: fakeFetch})
//
// It answers the way the public API does, with made-up services and times.
// Nothing is sent anywhere. The verification code is 123456.
globalThis.fakeFetch = (function() {
  var services = [
    {id: 15, title: 'Massage', interval: 60, price: '80.0', booking_type: 'appointment', booking_capacity: 1},
    {id: 16, title: 'Body scrub', interval: 45, price: '55.0', booking_type: 'appointment', booking_capacity: 1}
  ];
  var resources = [{id: 10, title: 'Anna'}, {id: 11, title: 'Jonas'}];
  var bookings = {};
  var taken = {};

  function day(date) {
    return date.getFullYear() + '-' + ('0' + (date.getMonth() + 1)).slice(-2) + '-' + ('0' + date.getDate()).slice(-2);
  }

  // Weekdays from 9 to 16, with some times left out so the days differ
  function slots(service, from, to) {
    var list = [];
    var start = new Date(from + 'T00:00:00');
    var end = new Date(to + 'T00:00:00');
    for (var date = start; date <= end; date = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1)) {
      if (date.getDay() === 0 || date.getDay() === 6) continue;
      for (var minutes = 9 * 60; minutes + service.interval <= 16 * 60; minutes += service.interval) {
        var begins = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 0, minutes);
        if (begins < new Date() || (date.getDate() * 7 + minutes / 15 + service.id) % 3 === 0) continue;
        var stamp = begins.toISOString();
        if (taken[service.id + stamp]) continue;
        list.push({
          timestamp: stamp,
          timestamp_end: new Date(+begins + service.interval * 60000).toISOString(),
          formatted_timestamp: begins.toLocaleString('en-GB', {dateStyle: 'full', timeStyle: 'short'}),
          formatted_timestamp_end: new Date(+begins + service.interval * 60000).toLocaleString('en-GB', {dateStyle: 'full', timeStyle: 'short'}),
          free: 1,
          available_resources: [10, 11],
          maximum_capacity: 1
        });
      }
    }
    return list;
  }

  function answer(method, url, body) {
    var path = url.pathname;
    var query = url.searchParams;
    var today = day(new Date());
    var match;

    if (path === '/services') return [200, services.map(function(service) { return {service: service}; })];
    if (path === '/resources') return [200, resources.map(function(resource) { return {resource: resource}; })];
    if ((match = /^\/resources\/(\d+)$/.exec(path))) {
      var resource = resources.filter(function(item) { return item.id === +match[1]; })[0];
      return resource ? [200, {resource: resource}] : [404, {}];
    }
    if ((match = /^\/services\/(\d+)(\/\w+)?$/.exec(path))) {
      var service = services.filter(function(item) { return item.id === +match[1]; })[0];
      if (!service) return [404, {}];
      if (!match[2]) return [200, {service: service}];
      if (match[2] === '/providers') return [200, resources.map(function(item) { return {provider: {id: item.id, resource_id: item.id, resource: item}}; })];
      var from = query.get('from') || today;
      if (match[2] === '/slots') return [200, slots(service, from, query.get('to') || from)];
      var later = new Date(from + 'T00:00:00');
      later.setDate(later.getDate() + 30);
      var dates = slots(service, from, query.get('to') || day(later)).map(function(slot) { return day(new Date(slot.timestamp)); });
      dates = dates.filter(function(date, i) { return dates.indexOf(date) === i; });
      if (match[2] === '/available_dates') return [200, dates.map(function(date) { return {available_date: {date: date}}; })];
      if (match[2] === '/next_available_date') return [200, dates.slice(0, 1).map(function(date) { return {available_date: date}; })];
    }
    if (method === 'POST' && path === '/bookings') {
      var wanted = body.booking;
      var person = wanted.person_attributes || {};
      if (!person.name) return [400, {person: {name: ["can't be blank"]}}];
      if (!/^\S+@\S+\.\S+$/.test(person.email || '')) return [400, {person: {email: ['is invalid']}}];
      var key = wanted.service_id + new Date(wanted.booked_from).toISOString();
      if (taken[key]) return [400, {base: ['Not available at selected time.']}];
      taken[key] = true;
      var id = 7000 + Object.keys(bookings).length;
      bookings[id] = {
        id: id, state: 'awaiting_verification', verification_method: 'email', service_id: wanted.service_id, resource_id: wanted.resource_id || 10,
        booked_from: wanted.booked_from, booked_to: wanted.booked_to, notes: wanted.notes || null,
        expires_at: new Date(Date.now() + 15 * 60000).toISOString(), person: {name: person.name, email: person.email}
      };
      return [200, {booking: Object.assign({token: 'token-' + id}, bookings[id])}];
    }
    if ((match = /^\/bookings\/(\d+)(\/verify)?$/.exec(path)) && bookings[match[1]]) {
      var booking = bookings[match[1]];
      if (method === 'PUT' && match[2]) {
        if (body.verification_code !== '123456') return [400, {error: {description: 'Incorrect code'}}];
        booking.state = 'confirmed';
        return [200, {booking: booking}];
      }
      if (method === 'GET' && query.get('token') === 'token-' + booking.id) return [200, {booking: booking}];
    }
    return [404, {}];
  }

  return function(address, init) {
    var result = answer(init.method, new URL(address), init.body && JSON.parse(init.body));
    return new Promise(function(done) {
      setTimeout(function() {
        done({ok: result[0] < 400, status: result[0], json: function() { return Promise.resolve(result[1]); }});
      }, 150);
    });
  };
})();
