import { timelineRange, timesOf, visibleRange } from './calendarModel.js';
import type { TimelineScale, VisibleRange } from './calendarModel.js';
import { eventsOnDay, layoutOverlaps } from './events.js';
import type { CalendarEvent, Segment } from './events.js';
import { MINUTES_PER_DAY, dayOf, daysInMonth, fromDayNumber, isoOfDay } from './isoDate.js';
import { formatDateRange, formatDayNumber, formatHour, formatLongDate, formatMonthYear, formatTime, formatYear, monthNames } from './localeDates.js';

/** A record in a day of the agenda */
export interface AgendaRecord {
    readonly key: string;
    readonly title: string;
    /** The times as the locale writes them (`9:30 AM – 10:00 AM`), or empty for an all-day record */
    readonly time: string;
    /** The name of the record for a screen reader: the title and its times */
    readonly label: string;
}

/** A day of the agenda that has records */
export interface AgendaDay {
    readonly iso: string;
    readonly label: string;
    readonly today: boolean;
    readonly active: boolean;
    readonly records: readonly AgendaRecord[];
}

export interface AgendaModel {
    readonly heading: string;
    /** The days of the month that have records, in order; a day with none is left out */
    readonly days: readonly AgendaDay[];
    readonly range: VisibleRange;
}

export interface AgendaInput {
    readonly focus: string;
    readonly events: readonly CalendarEvent[];
    readonly locale: string;
    readonly today: string;
}

/**
 * The agenda of the month that holds the focused date: each day that has records, with them in the order of the day
 * (all-day records first, then by start). A record that spans days is listed on each of them; on a day after its first
 * its time is left out, as the week view does
 */
export function buildAgenda(input: AgendaInput): AgendaModel {
    const range = visibleRange('agenda', input.focus, 0);
    const first = dayOf(range.start) as number;
    const last = dayOf(range.end) as number;
    const days: AgendaDay[] = [];
    for (let day = first; day <= last; day++) {
        const found = eventsOnDay(input.events, day);
        if (found.length === 0) continue;
        const iso = isoOfDay(day);
        days.push({
            iso,
            label: formatLongDate(iso, input.locale),
            today: iso === input.today,
            active: iso === input.focus,
            records: found.map((event) => {
                const time = event.allDay || event.firstDay !== day ? '' : timesOf(event, input.locale);
                return { key: event.key, title: event.title, time, label: time === '' ? event.title : `${event.title}, ${time}` };
            })
        });
    }
    return { heading: formatMonthYear(input.focus, input.locale), days, range };
}

/** A resource row of the timeline: a room, a person */
export interface TimelineResource {
    readonly key: string;
    readonly label: string;
}

/** A record placed in a timeline row */
export interface TimelineRecord {
    readonly key: string;
    readonly title: string;
    /** The start time as the locale writes it; empty for a record that began before the day, and at the day and month scales */
    readonly time: string;
    readonly label: string;
    /** Minutes from the start of the range to the start, `--sui-start`, and the length in the range, `--sui-span` */
    readonly start: number;
    readonly span: number;
    /** The lane among records of the row that overlap, from 0, and how many lanes the group has */
    readonly lane: number;
    readonly lanes: number;
}

export interface TimelineRow {
    readonly key: string;
    readonly label: string;
    readonly records: readonly TimelineRecord[];
    /** The all-day records of the row, shown with its label; at the hour scale only, the wider scales place them on the track */
    readonly allDay: readonly { readonly key: string; readonly title: string }[];
}

/** One stretch of the track: an hour, a day or a month, and how many days it holds (its share of the track's width) */
export interface TimelineTick {
    readonly label: string;
    readonly days: number;
}

export interface TimelineModel {
    readonly heading: string;
    readonly rows: readonly TimelineRow[];
    /** The stretches across the track: 24 hours, the days of the month, or the 12 months */
    readonly ticks: readonly TimelineTick[];
    /** The minutes the track spans, `--sui-total`, and the least a record is drawn, `--sui-min` (a 96th of the track) */
    readonly total: number;
    readonly minSpan: number;
    readonly range: VisibleRange;
}

export interface TimelineInput extends AgendaInput {
    /**
     * The rows in order. Empty, the rows are the resources the range's records name, in the order they first appear; a
     * record whose resource is not a row is not shown
     */
    readonly resources: readonly TimelineResource[];
    /** `hour` (the default): the focused day, 24 hours across; `day`: its month, a day each; `month`: its year, a month each */
    readonly scale?: TimelineScale;
}

/** The part of a record inside the range that starts on day `first` and spans `total` minutes, clipped to it */
function segmentIn(event: CalendarEvent, first: number, total: number): Segment | undefined {
    const offset = (event.firstDay - first) * MINUTES_PER_DAY;
    const start = Math.max(0, offset + event.startMinute);
    const end = Math.min(total, offset + Math.max(event.endMinute, event.startMinute));
    return end < start || start >= total ? undefined : { event, start, span: end - start };
}

/**
 * The timeline of the focused date: a row per resource with time running across, at the hour scale the focused day, at
 * the day scale its month and at the month scale its year. A record is clipped to the range and placed by minutes from
 * its start; records of a row that overlap take lanes (`layoutOverlaps`, judged at the drawn length), so the row grows
 * instead of hiding one. At the hour scale an all-day record stands with the row's label; at the wider scales every
 * record, all-day ones too, is placed on the track, and its label carries its dates
 */
export function buildTimeline(input: TimelineInput): TimelineModel {
    const scale = input.scale ?? 'hour';
    const range = timelineRange(input.focus, scale);
    const first = dayOf(range.start) as number;
    const last = dayOf(range.end) as number;
    const total = (last - first + 1) * MINUTES_PER_DAY;
    const minSpan = total / 96;
    const found = input.events
        .filter((event) => event.firstDay <= last && event.lastDay >= first)
        .sort((a, b) => a.firstDay - b.firstDay || a.startMinute - b.startMinute || a.position - b.position);
    const resources: TimelineResource[] =
        input.resources.length > 0
            ? [...input.resources]
            : [...new Set(found.map((event) => event.resource).filter((resource) => resource !== ''))].map((key) => ({ key, label: key }));
    const hourly = scale === 'hour';
    const rows: TimelineRow[] = resources.map((resource) => {
        const own = found.filter((event) => event.resource === resource.key);
        const segments = own
            .filter((event) => !hourly || !event.allDay)
            .map((event) => segmentIn(event, first, total))
            .filter((segment): segment is Segment => segment !== undefined);
        const records: TimelineRecord[] = layoutOverlaps(segments, minSpan).map((placed) => {
            const event = placed.event;
            const when = hourly ? timesOf(event, input.locale) : formatDateRange(isoOfDay(event.firstDay), isoOfDay(event.lastDay), input.locale);
            return {
                key: event.key,
                title: event.title,
                time: !hourly || (event.firstDay < first && placed.start === 0) ? '' : formatTime(event.startMinute % MINUTES_PER_DAY, input.locale),
                label: `${event.title}, ${resource.label}, ${when}`,
                start: placed.start,
                span: placed.span,
                lane: placed.column,
                lanes: placed.columns
            };
        });
        const allDay = hourly ? own.filter((event) => event.allDay).map((event) => ({ key: event.key, title: event.title })) : [];
        return { key: resource.key, label: resource.label, records, allDay };
    });
    return { heading: timelineHeading(input.focus, scale, input.locale), rows, ticks: timelineTicks(first, last, scale, input.locale), total, minSpan, range };
}

function timelineHeading(focus: string, scale: TimelineScale, locale: string): string {
    return scale === 'hour' ? formatLongDate(focus, locale) : scale === 'day' ? formatMonthYear(focus, locale) : formatYear(focus, locale);
}

function timelineTicks(first: number, last: number, scale: TimelineScale, locale: string): TimelineTick[] {
    if (scale === 'hour') return Array.from({ length: 24 }, (_, hour) => ({ label: formatHour(hour, locale), days: 1 / 24 }));
    if (scale === 'day') return Array.from({ length: last - first + 1 }, (_, index) => ({ label: formatDayNumber(index + 1, locale), days: 1 }));
    const year = fromDayNumber(first).year;
    return monthNames(locale, 'short').map((label, index) => ({ label, days: daysInMonth(year, index + 1) }));
}
