import { connectDB, closeDB } from '../config/db.js';
import { Token } from '../models/Token.js';
import { env } from '../config/env.js';
import { getClinicDateString } from '../utils/clinicDate.js';

/**
 * Give every token a clinic day and clinic, so the unique
 * (doctorId, queueDate, tokenNumber) index can be built.
 *
 * @returns {Promise<number>} how many tokens were backfilled
 */
export const backfillQueueDate = async () => {
  const tokens = await Token.find({ queueDate: { $exists: false } });
  let updated = 0;

  for (const token of tokens) {
    token.queueDate = getClinicDateString(token.bookingTime);
    token.clinicId = token.clinicId || env.DEFAULT_CLINIC_ID;
    await token.save();
    updated += 1;
  }

  return updated;
};

/**
 * Report duplicate (doctorId, queueDate, tokenNumber) rows.
 *
 * @returns {Promise<Array<{ doctorId: string, queueDate: string, tokenNumber: number, count: number }>>}
 */
export const findDuplicateTokenNumbers = async () => {
  const duplicates = await Token.aggregate([
    { $group: { _id: { doctorId: '$doctorId', queueDate: '$queueDate', tokenNumber: '$tokenNumber' }, count: { $sum: 1 } } },
    { $match: { count: { $gt: 1 } } },
    { $sort: { '_id.doctorId': 1, '_id.queueDate': 1, '_id.tokenNumber': 1 } },
  ]);

  return duplicates.map((entry) => ({
    doctorId: entry._id.doctorId,
    queueDate: entry._id.queueDate,
    tokenNumber: entry._id.tokenNumber,
    count: entry.count,
  }));
};

/**
 * Run every migration step in order.
 *
 * @returns {Promise<void>}
 * @throws {Error} when duplicate token numbers block the unique index
 */
export const runMigrations = async () => {
  const updated = await backfillQueueDate();
  console.log(`✅ Backfilled queueDate on ${updated} token(s)`);

  const duplicates = await findDuplicateTokenNumbers();
  if (duplicates.length > 0) {
    console.error('❌ Duplicate (doctorId, queueDate, tokenNumber) rows found:');
    for (const duplicate of duplicates) {
      console.error(`   doctorId=${duplicate.doctorId} queueDate=${duplicate.queueDate} tokenNumber=${duplicate.tokenNumber} count=${duplicate.count}`);
    }
    console.error('   Resolve these duplicates by hand, then re-run the migration.');
    throw new Error('Duplicate token numbers prevent the unique index');
  }

  await Token.syncIndexes();
  console.log('✅ Token indexes are in sync');
};

const isMain = process.argv[1] && process.argv[1].endsWith('migrate.js');

if (isMain) {
  if (process.env.NODE_ENV === 'test') {
    console.error('❌ Refusing to run migrations with NODE_ENV=test. Call runMigrations() programmatically instead.');
    process.exit(1);
  }

  connectDB()
    .then(runMigrations)
    .then(() => closeDB())
    .then(() => process.exit(0))
    .catch(async (error) => {
      console.error('❌ Migration failed:', error.message);
      await closeDB();
      process.exit(1);
    });
}
