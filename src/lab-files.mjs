import { randomBytes } from 'node:crypto'
import { hash, check, ref } from './db.mjs'
import { inspect, put, get, remove } from './storage.mjs'
import { kinds, labRole, owned, studentRecord, activity, text, oneOf, documentCategories } from './lab-data.mjs'

// Files are private: every read and write passes an ownership check on the
// server. The owner is the student the file belongs to; the administrator may
// read and add files for any student. Nothing is stored on the function's
// temporary filesystem in a hosted deployment.
const purposes = ['photo', 'document', 'evidence']
export async function storeFile(db, user, { name, bytes, declared = '', purpose, title = '', category = '', student = '' }) {
  const role = await labRole(db, user)
  check(role, 'Sign in to continue.', 401)
  oneOf(purpose, purposes, 'file purpose')
  let owner = user
  if (role === 'student') check(purpose !== 'document', 'Only the administrator adds internship documents.', 403)
  else {
    check(purpose !== 'photo', 'Profile photos are uploaded by the student.', 403)
    const record = await studentRecord(db, student || user)
    check(record, 'Student not found.', 404)
    owner = record.owner
  }
  const meta = inspect(name, bytes, declared)
  const key = randomBytes(16).toString('hex') + '.' + meta.ext
  const storage = await put(key, bytes, meta.type)
  const id = ref('FILE')
  await db.set(kinds.file, id, { id, key, storage, purpose, ...meta, uploadedBy: user, createdAt: Date.now() }, owner)
  if (purpose === 'photo') {
    const profileKey = hash(owner), profile = (await db.get(kinds.profile, profileKey)) || {}
    const previous = profile.photo && await db.get(kinds.file, profile.photo)
    if (previous) {
      await remove(previous.key).catch(() => {})
      await db.del(kinds.file, previous.id)
    }
    await db.set(kinds.profile, profileKey, { ...profile, photo: id }, owner)
  } else {
    await db.set(kinds.document, id, { id, student: owner, title: text(title, 160, 'title'), category: oneOf(category || (purpose === 'document' ? 'Internship document' : 'Research evidence'), documentCategories, 'category'), fileId: id, name: meta.name, type: meta.type, size: meta.size, uploadedBy: user, createdAt: Date.now() }, owner)
    await activity(db, owner, 'Document added: ' + meta.name, '/lab/documents')
  }
  return { id, ...meta }
}
export async function readFile(db, user, id) {
  const file = owned(await db.get(kinds.file, String(id || '')), user)
  const bytes = Buffer.from(await get(file.key))
  return { bytes, type: file.type, name: file.name }
}
