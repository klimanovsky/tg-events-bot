/** A channel as resolved by a source. */
export interface ChannelInfo {
  /** Stable key used in the database (the channel's numeric id as a string). */
  key: string;
  title: string;
  username?: string;
}

/** One message from a channel. */
export interface Post {
  channelKey: string;
  channelTitle: string;
  msgId: number;
  date: Date;
  text: string;
  /** Link to the original post. */
  url: string;
  /** URLs found in the post (text links, plain links, link preview). */
  links: string[];
}

/** An event as extracted from one post. Dates are local (YYYY-MM-DD), times HH:MM. */
export interface ExtractedEvent {
  title: string;
  summary: string | null;
  category: string | null;
  startDate: string;
  endDate: string | null;
  startTime: string | null;
  endTime: string | null;
  venue: string | null;
  address: string | null;
  city: string | null;
  isOnline: boolean;
  price: string | null;
  registration: string | null;
  website: string | null;
}

export interface EventSource {
  url: string;
  channelTitle: string;
}

/** An event as stored, with every post that announced it. */
export interface StoredEvent extends ExtractedEvent {
  id: number;
  sources: EventSource[];
}
