import fs from 'fs';
import path from 'path';

const TRACK_FILE = path.join(__dirname, '..', '.cleanup-ids.json');

export interface TrackedEntities {
  userIds: string[];
  emails: string[];
}

export function trackUser(id?: string, email?: string) {
  const data: TrackedEntities = fs.existsSync(TRACK_FILE)
    ? JSON.parse(fs.readFileSync(TRACK_FILE, 'utf-8'))
    : { userIds: [], emails: [] };
  if (id && !data.userIds.includes(id)) data.userIds.push(id);
  if (email && !data.emails.includes(email)) data.emails.push(email);
  fs.writeFileSync(TRACK_FILE, JSON.stringify(data, null, 2));
}

export function readTracked(): TrackedEntities {
  if (!fs.existsSync(TRACK_FILE)) return { userIds: [], emails: [] };
  return JSON.parse(fs.readFileSync(TRACK_FILE, 'utf-8'));
}
