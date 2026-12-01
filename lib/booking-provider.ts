// Contract for a future provider adapter. Manual reservations work independently.
export type BookingLookup = {
  type: "항공" | "기차" | "버스" | "배" | "기타";
  service: string;
  departureDate: string;
};

export type BookingSource = {
  name: string;
  url: string;
  fetchedAt: string;
};

export type BookingObservation = {
  source: BookingSource;
  departure?: {instant: string; zone: string};
  arrival?: {instant: string; zone: string};
  deadlines?: {
    immigration?: {instant: string; zone: string};
    carrierCheckIn?: {instant: string; zone: string};
    boarding?: {instant: string; zone: string};
  };
};

export interface BookingProvider {
  lookup(query: BookingLookup, signal: AbortSignal): Promise<BookingObservation | null>;
}
