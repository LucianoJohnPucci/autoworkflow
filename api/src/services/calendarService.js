// =============================================================================
// Calendar Service (CalDAV Integration)
// =============================================================================
// Integrates with Nextcloud's CalDAV server for calendar management.
// Handles time-blocking, availability queries, and event synchronization.
// =============================================================================

const dav = require('dav');
const ICAL = require('ical.js');
const logger = require('../utils/logger');
const { v4: uuidv4 } = require('uuid');

// -----------------------------------------------------------------------------
// Configuration
// -----------------------------------------------------------------------------

/**
 * Gets CalDAV configuration from environment.
 * 
 * @returns {Object} - CalDAV configuration
 */
function getConfig() {
  return {
    serverUrl: process.env.NEXTCLOUD_URL || 'http://localhost:8080',
    username: process.env.NEXTCLOUD_USERNAME,
    password: process.env.NEXTCLOUD_PASSWORD
  };
}

// -----------------------------------------------------------------------------
// CalDAV Client
// -----------------------------------------------------------------------------

/**
 * Creates a CalDAV client with authentication.
 * 
 * @returns {Object} - DAV transport and credentials
 */
function createClient() {
  const config = getConfig();
  
  if (!config.username || !config.password) {
    throw new Error('Nextcloud credentials not configured');
  }
  
  const xhr = new dav.transport.Basic(
    new dav.Credentials({
      username: config.username,
      password: config.password
    })
  );
  
  return { xhr, config };
}

// -----------------------------------------------------------------------------
// Calendar Discovery
// -----------------------------------------------------------------------------

/**
 * Discovers all calendars for the configured user.
 * 
 * @returns {Promise<Array>} - Array of calendar objects
 */
async function discoverCalendars() {
  try {
    const { xhr, config } = createClient();
    
    // CalDAV URL for Nextcloud
    const calendarUrl = `${config.serverUrl}/remote.php/dav/calendars/${config.username}/`;
    
    const account = await dav.createAccount({
      server: calendarUrl,
      xhr: xhr,
      loadObjects: false
    });
    
    logger.info(`Discovered ${account.calendars.length} calendars`);
    
    return account.calendars.map(cal => ({
      url: cal.url,
      displayName: cal.displayName,
      ctag: cal.ctag,
      color: cal.calendarColor
    }));
    
  } catch (error) {
    logger.error('Calendar discovery failed:', error);
    throw error;
  }
}

/**
 * Gets or creates a calendar by name.
 * 
 * @param {string} name - Calendar display name
 * @returns {Promise<Object>} - Calendar object
 */
async function getOrCreateCalendar(name) {
  const calendars = await discoverCalendars();
  
  // Check if calendar exists
  const existing = calendars.find(c => c.displayName === name);
  if (existing) {
    return existing;
  }
  
  // Note: Creating calendars via CalDAV requires MKCALENDAR
  // For simplicity, we'll throw an error if calendar doesn't exist
  throw new Error(`Calendar "${name}" not found. Please create it in Nextcloud first.`);
}

// -----------------------------------------------------------------------------
// Event Operations
// -----------------------------------------------------------------------------

/**
 * Creates a calendar event for a task time block.
 * 
 * @param {Object} options - Event options
 * @param {string} options.calendarId - Calendar URL or name
 * @param {string} options.title - Event title
 * @param {string} options.description - Event description
 * @param {Date} options.startTime - Event start time
 * @param {Date} options.endTime - Event end time
 * @param {string} options.taskId - Associated task ID (stored in description)
 * @returns {Promise<Object>} - Created event
 */
async function createEvent(options) {
  try {
    const { xhr, config } = createClient();
    
    // Generate unique event ID
    const eventUid = uuidv4();
    
    // Build iCalendar event
    const icsContent = buildIcsEvent({
      uid: eventUid,
      summary: options.title,
      description: options.description || '',
      dtstart: options.startTime,
      dtend: options.endTime,
      taskId: options.taskId
    });
    
    // Determine calendar URL
    let calendarUrl = options.calendarId;
    if (!calendarUrl.startsWith('http')) {
      // Assume it's a calendar name, construct URL
      calendarUrl = `${config.serverUrl}/remote.php/dav/calendars/${config.username}/${options.calendarId}/`;
    }
    
    // Create the event
    const eventUrl = `${calendarUrl}${eventUid}.ics`;
    
    // Use PUT to create the event
    const response = await fetch(eventUrl, {
      method: 'PUT',
      headers: {
        'Content-Type': 'text/calendar; charset=utf-8',
        'Authorization': 'Basic ' + Buffer.from(`${config.username}:${config.password}`).toString('base64')
      },
      body: icsContent
    });
    
    if (!response.ok) {
      throw new Error(`Failed to create event: ${response.status} ${response.statusText}`);
    }
    
    logger.info(`Calendar event created: ${eventUid}`);
    
    return {
      uid: eventUid,
      url: eventUrl,
      summary: options.title,
      startTime: options.startTime,
      endTime: options.endTime
    };
    
  } catch (error) {
    logger.error('Create event failed:', error);
    throw error;
  }
}

/**
 * Gets events from a calendar within a date range.
 * 
 * @param {string} calendarId - Calendar URL or name
 * @param {Date} startDate - Range start
 * @param {Date} endDate - Range end
 * @returns {Promise<Array>} - Array of events
 */
async function getEvents(calendarId, startDate, endDate) {
  try {
    const { xhr, config } = createClient();
    
    // Determine calendar URL
    let calendarUrl = calendarId;
    if (!calendarUrl.startsWith('http')) {
      calendarUrl = `${config.serverUrl}/remote.php/dav/calendars/${config.username}/${calendarId}/`;
    }
    
    // Build REPORT request for time range query
    const reportBody = `<?xml version="1.0" encoding="utf-8" ?>
<C:calendar-query xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav">
  <D:prop>
    <D:getetag/>
    <C:calendar-data/>
  </D:prop>
  <C:filter>
    <C:comp-filter name="VCALENDAR">
      <C:comp-filter name="VEVENT">
        <C:time-range start="${formatIcsDate(startDate)}" end="${formatIcsDate(endDate)}"/>
      </C:comp-filter>
    </C:comp-filter>
  </C:filter>
</C:calendar-query>`;

    const response = await fetch(calendarUrl, {
      method: 'REPORT',
      headers: {
        'Content-Type': 'application/xml; charset=utf-8',
        'Depth': '1',
        'Authorization': 'Basic ' + Buffer.from(`${config.username}:${config.password}`).toString('base64')
      },
      body: reportBody
    });
    
    if (!response.ok) {
      throw new Error(`Failed to query events: ${response.status}`);
    }
    
    const xmlText = await response.text();
    const events = parseCalendarResponse(xmlText);
    
    logger.debug(`Found ${events.length} events in range`);
    return events;
    
  } catch (error) {
    logger.error('Get events failed:', error);
    throw error;
  }
}

/**
 * Deletes a calendar event.
 * 
 * @param {string} eventUrl - Full URL to the event
 * @returns {Promise<boolean>} - True if deleted
 */
async function deleteEvent(eventUrl) {
  try {
    const config = getConfig();
    
    const response = await fetch(eventUrl, {
      method: 'DELETE',
      headers: {
        'Authorization': 'Basic ' + Buffer.from(`${config.username}:${config.password}`).toString('base64')
      }
    });
    
    if (response.ok || response.status === 404) {
      logger.info(`Calendar event deleted: ${eventUrl}`);
      return true;
    }
    
    throw new Error(`Failed to delete event: ${response.status}`);
    
  } catch (error) {
    logger.error('Delete event failed:', error);
    throw error;
  }
}

// -----------------------------------------------------------------------------
// Availability Checking
// -----------------------------------------------------------------------------

/**
 * Checks if a time slot is available (no conflicting events).
 * 
 * @param {string} calendarId - Calendar to check
 * @param {Date} startTime - Slot start time
 * @param {Date} endTime - Slot end time
 * @returns {Promise<Object>} - Availability result
 */
async function checkAvailability(calendarId, startTime, endTime) {
  try {
    // Get events that might overlap
    const events = await getEvents(calendarId, startTime, endTime);
    
    // Check for any overlapping events
    const conflicts = events.filter(event => {
      const eventStart = new Date(event.startTime);
      const eventEnd = new Date(event.endTime);
      
      // Check for overlap
      return (startTime < eventEnd && endTime > eventStart);
    });
    
    return {
      available: conflicts.length === 0,
      conflicts: conflicts.map(e => ({
        uid: e.uid,
        summary: e.summary,
        startTime: e.startTime,
        endTime: e.endTime
      }))
    };
    
  } catch (error) {
    logger.error('Availability check failed:', error);
    // Return unavailable on error to be safe
    return {
      available: false,
      error: error.message,
      conflicts: []
    };
  }
}

/**
 * Finds available time slots within a date range.
 * 
 * @param {string} calendarId - Calendar to check
 * @param {Date} startDate - Range start
 * @param {Date} endDate - Range end
 * @param {number} slotDuration - Desired slot duration in minutes
 * @param {Object} workingHours - Working hours config {start: '09:00', end: '17:00'}
 * @returns {Promise<Array>} - Array of available slots
 */
async function findAvailableSlots(calendarId, startDate, endDate, slotDuration = 60, workingHours = null) {
  try {
    // Get all events in range
    const events = await getEvents(calendarId, startDate, endDate);
    
    // Default working hours
    const hours = workingHours || { start: '09:00', end: '17:00' };
    
    const availableSlots = [];
    const slotMs = slotDuration * 60 * 1000;
    
    // Iterate through each day
    let currentDate = new Date(startDate);
    while (currentDate < endDate) {
      // Set working hours for this day
      const dayStart = new Date(currentDate);
      const [startHour, startMin] = hours.start.split(':').map(Number);
      dayStart.setHours(startHour, startMin, 0, 0);
      
      const dayEnd = new Date(currentDate);
      const [endHour, endMin] = hours.end.split(':').map(Number);
      dayEnd.setHours(endHour, endMin, 0, 0);
      
      // Find busy periods for this day
      const dayEvents = events.filter(e => {
        const eStart = new Date(e.startTime);
        return eStart.toDateString() === currentDate.toDateString();
      }).sort((a, b) => new Date(a.startTime) - new Date(b.startTime));
      
      // Find gaps between events
      let slotStart = dayStart;
      
      for (const event of dayEvents) {
        const eventStart = new Date(event.startTime);
        const eventEnd = new Date(event.endTime);
        
        // Check if there's a gap before this event
        if (eventStart > slotStart) {
          const gapDuration = eventStart - slotStart;
          if (gapDuration >= slotMs) {
            // Add slots in this gap
            let gapSlotStart = new Date(slotStart);
            while (gapSlotStart.getTime() + slotMs <= eventStart.getTime()) {
              availableSlots.push({
                startTime: new Date(gapSlotStart),
                endTime: new Date(gapSlotStart.getTime() + slotMs),
                duration: slotDuration
              });
              gapSlotStart = new Date(gapSlotStart.getTime() + slotMs);
            }
          }
        }
        
        // Move slot start to after this event
        if (eventEnd > slotStart) {
          slotStart = eventEnd;
        }
      }
      
      // Check for remaining time after last event
      if (slotStart < dayEnd) {
        let gapSlotStart = new Date(slotStart);
        while (gapSlotStart.getTime() + slotMs <= dayEnd.getTime()) {
          availableSlots.push({
            startTime: new Date(gapSlotStart),
            endTime: new Date(gapSlotStart.getTime() + slotMs),
            duration: slotDuration
          });
          gapSlotStart = new Date(gapSlotStart.getTime() + slotMs);
        }
      }
      
      // Move to next day
      currentDate.setDate(currentDate.getDate() + 1);
    }
    
    return availableSlots;
    
  } catch (error) {
    logger.error('Find available slots failed:', error);
    return [];
  }
}

// -----------------------------------------------------------------------------
// Utility Functions
// -----------------------------------------------------------------------------

/**
 * Builds an iCalendar event string.
 * 
 * @param {Object} event - Event data
 * @returns {string} - ICS content
 */
function buildIcsEvent(event) {
  const now = new Date();
  
  return `BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//Task Manager//EN
BEGIN:VEVENT
UID:${event.uid}
DTSTAMP:${formatIcsDate(now)}
DTSTART:${formatIcsDate(event.dtstart)}
DTEND:${formatIcsDate(event.dtend)}
SUMMARY:${escapeIcsText(event.summary)}
DESCRIPTION:${escapeIcsText(event.description)}${event.taskId ? `\\nTask ID: ${event.taskId}` : ''}
END:VEVENT
END:VCALENDAR`;
}

/**
 * Formats a Date as iCalendar datetime.
 * 
 * @param {Date} date - Date to format
 * @returns {string} - Formatted string (e.g., "20240115T103000Z")
 */
function formatIcsDate(date) {
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

/**
 * Escapes text for iCalendar format.
 * 
 * @param {string} text - Text to escape
 * @returns {string} - Escaped text
 */
function escapeIcsText(text) {
  if (!text) return '';
  return text
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\n/g, '\\n');
}

/**
 * Parses CalDAV REPORT response XML.
 * 
 * @param {string} xmlText - XML response text
 * @returns {Array} - Parsed events
 */
function parseCalendarResponse(xmlText) {
  const events = [];
  
  // Simple regex parsing for calendar-data
  // In production, use proper XML parser
  const dataRegex = /<cal:calendar-data[^>]*>([\s\S]*?)<\/cal:calendar-data>/gi;
  let match;
  
  while ((match = dataRegex.exec(xmlText)) !== null) {
    try {
      const icsData = match[1]
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&amp;/g, '&');
      
      const jcal = ICAL.parse(icsData);
      const comp = new ICAL.Component(jcal);
      const vevent = comp.getFirstSubcomponent('vevent');
      
      if (vevent) {
        const event = new ICAL.Event(vevent);
        events.push({
          uid: event.uid,
          summary: event.summary,
          description: event.description,
          startTime: event.startDate.toJSDate(),
          endTime: event.endDate.toJSDate()
        });
      }
    } catch (e) {
      logger.warn('Failed to parse event:', e.message);
    }
  }
  
  return events;
}

// -----------------------------------------------------------------------------
// Health Check
// -----------------------------------------------------------------------------

/**
 * Tests the Nextcloud/CalDAV connection.
 * 
 * @returns {Promise<Object>} - Health check result
 */
async function healthCheck() {
  try {
    const calendars = await discoverCalendars();
    return {
      healthy: true,
      calendarsFound: calendars.length
    };
  } catch (error) {
    return {
      healthy: false,
      error: error.message
    };
  }
}

// -----------------------------------------------------------------------------
// Exports
// -----------------------------------------------------------------------------
module.exports = {
  discoverCalendars,
  getOrCreateCalendar,
  createEvent,
  getEvents,
  deleteEvent,
  checkAvailability,
  findAvailableSlots,
  healthCheck
};

