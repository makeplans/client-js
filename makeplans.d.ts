// Types for the client. The API's own attributes are listed where the client
// or its users lean on them; an answer can hold more (see developer.makeplans.com).

export type DateInput = Date | string;

/** An id as the API gives it, or as text from a URL or a form. */
export type Id = number | string;

export interface MakeplansOptions {
  /** Replaces the global fetch: for tests, a proxy or dummy data. */
  fetch?: (url: string, init: {method: string; headers: Record<string, string>; body?: string; signal?: AbortSignal}) => Promise<{ok: boolean; status: number; json(): Promise<unknown>}>;
}

export interface Service {
  id: number;
  title: string;
  booking_type: string;
  /** Length of a time in minutes. */
  interval: number;
  price: string | null;
  booking_capacity: number;
  custom_data: Record<string, unknown> | null;
  [attribute: string]: unknown;
}

export interface Resource {
  id: number;
  title: string;
  capacity?: number;
  [attribute: string]: unknown;
}

export interface Provider {
  id: number;
  resource_id: number;
  resource: {id: number; title: string};
}

export interface Category {
  id: number;
  title: string;
  parent_id: number | null;
}

export interface MakeplansEvent {
  id: number;
  title: string;
  description: string | null;
  starts_at: string;
  ends_at: string;
  capacity: number;
  availability: number;
  [attribute: string]: unknown;
}

export interface Slot {
  timestamp: string;
  timestamp_end: string;
  formatted_timestamp: string;
  formatted_timestamp_end: string;
  /** How many can still book this time. */
  free: number;
  /** Ids of the resources that are free. */
  available_resources: number[];
  maximum_capacity: number;
  /** Only when the service has price rules. */
  price?: string;
  /** Added by the client: timestamp and timestamp_end as dates. */
  start: Date;
  end: Date;
}

export interface SlotOptions {
  from?: DateInput;
  to?: DateInput;
  selected_resources?: string | number[];
  /** Only times with at least this many free. */
  count?: number;
  /** Cancels the request; AbortSignal.timeout(8000) for a time limit. It then rejects with error.aborted. */
  signal?: AbortSignal;
}

export interface Person {
  name: string;
  email?: string;
  phonenumber?: string;
  /** One of Makeplans.locales. */
  locale?: string;
  custom_data?: Record<string, unknown>;
  [attribute: string]: unknown;
}

export interface NewBooking {
  service_id?: number;
  event_id?: number;
  booked_from?: DateInput;
  booked_to?: DateInput;
  resource_id?: number;
  selected_resources?: string;
  count?: number;
  notes?: string;
  custom_data?: Record<string, unknown>;
  coupon_code?: string;
  terms_accepted?: boolean;
  person_attributes: Person;
}

export type BookingState = 'awaiting_verification' | 'awaiting_payment' | 'awaiting_confirmation' | 'confirmed' | (string & {});

export interface Booking {
  id: number;
  state: BookingState;
  booked_from: string;
  booked_to: string;
  service_id: number | null;
  resource_id: number | null;
  event_id: number | null;
  expires_at: string | null;
  verification_method: 'email' | 'sms' | 'no_verification' | 'authenticated';
  /** Gives access to the booking. Answers to book() have it. */
  token?: string;
  /** Where the customer pays, when state is 'awaiting_payment'. */
  payment_url?: string;
  [attribute: string]: unknown;
}

export class MakeplansError extends Error {
  /** The HTTP status; 0 when no answer could be read. */
  status: number;
  /** The API's messages by attribute, for a refused booking. */
  errors: Record<string, unknown>;
  /** The time is no longer free. */
  taken: boolean;
  /** The request was cancelled through its signal, or the signal timed out. */
  aborted: boolean;
  /** Set when book() made the booking but could not verify it: retry verify(), not book(). */
  booking?: Booking;
  constructor(message: string, status: number, errors?: Record<string, unknown>);
}

export class Makeplans {
  /** The address every request goes to, such as https://youraccount.makeplans.com */
  base: string;

  /** account: the account's name, or the full address of its booking site. */
  constructor(account: string, options?: MakeplansOptions);

  static locales: string[];
  /** 'en-GB' → 'en', 'no' → 'nb', undefined for a language the API doesn't have. */
  static locale(tag: string): string | undefined;
  static messages(errors: Record<string, unknown>): string[];

  services(): Promise<Service[]>;
  service(id: Id): Promise<Service>;
  providers(serviceId: Id): Promise<Provider[]>;
  resources(): Promise<Resource[]>;
  resource(id: Id): Promise<Resource>;
  categories(): Promise<Category[]>;
  categoryServices(categoryId: Id): Promise<Service[]>;
  events(serviceId?: Id): Promise<MakeplansEvent[]>;
  event(id: Id): Promise<MakeplansEvent>;

  slots(serviceId: Id, options?: SlotOptions): Promise<Slot[]>;
  /** → ['2026-11-24', …] */
  availableDates(serviceId: Id, options?: Omit<SlotOptions, 'count'>): Promise<string[]>;
  /** → '2026-11-24', or null when nothing is free within 90 days. */
  nextAvailableDate(serviceId: Id, options?: Pick<SlotOptions, 'from' | 'selected_resources' | 'signal'>): Promise<string | null>;

  book(booking: NewBooking): Promise<Booking>;
  verify(bookingId: Id, code: string): Promise<Booking>;
  booking(id: Id, token: string): Promise<Booking>;
  calendarUrl(id: Id, token: string): string;

  /** Any other request to the public API. The answer is not unwrapped. */
  request(method: string, path: string, query?: Record<string, unknown> | null, body?: unknown, signal?: AbortSignal | null): Promise<unknown>;
}

export default Makeplans;
