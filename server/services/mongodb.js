import { GridFSBucket, MongoClient, ObjectId } from 'mongodb';

const uri = String(process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017').trim();
const databaseName = String(process.env.MONGODB_DATABASE || 'gateway_testsuite').trim();
let clientPromise;
let mongoClient;

export function mongoConfigured() {
  return Boolean(uri) && String(process.env.MONGODB_DISABLED || '').toLowerCase() !== 'true';
}

export async function mongoDatabase() {
  if (!uri) {
    const error = new Error('MONGODB_URI is not configured');
    error.statusCode = 503;
    throw error;
  }
  if (!clientPromise) {
    mongoClient = new MongoClient(uri, { serverSelectionTimeoutMS: 5_000 });
    clientPromise = mongoClient.connect().catch((error) => {
      clientPromise = undefined;
      mongoClient = undefined;
      throw error;
    });
  }
  return (await clientPromise).db(databaseName);
}

export async function closeMongoConnection() {
  if (mongoClient) await mongoClient.close();
  mongoClient = undefined;
  clientPromise = undefined;
}

export async function mediaBucket(kind) {
  const db = await mongoDatabase();
  return new GridFSBucket(db, { bucketName: kind === 'video' ? 'Test Videos' : 'Test Screen Shots' });
}

/**
 * One-time adoption of data written before accounts existed. Documents without
 * a workspace are assigned to the first registered user, so an upgrade never
 * loses the tests, runs and media that were already recorded.
 */
export async function claimLegacyMongoData({ workspaceId, userId }) {
  const db = await mongoDatabase();
  // The pre-account schema enforced globally unique scenario names.
  await db.collection('Tests').dropIndex('name_1').catch(() => {});
  const unowned = { workspaceId: { $exists: false } };
  await db.collection('Tests').updateMany(unowned, { $set: { workspaceId } });
  await db.collection('Test Runs').updateMany(unowned, { $set: { workspaceId, userId } });

  const index = db.collection('Media');
  if (await index.countDocuments({}) > 0) return;
  for (const [bucket, kind] of [['Test Screen Shots', 'image'], ['Test Videos', 'video']]) {
    const files = await db.collection(`${bucket}.files`).find({}).toArray();
    if (!files.length) continue;
    await index.insertMany(files.map((file) => {
      const metadata = file.metadata || {};
      const fileName = String(file.filename || '').split('/').pop() || 'kanıt';
      return {
        id: String(file._id),
        kind,
        workspaceId,
        fileName,
        originalPath: String(metadata.originalPath || file.filename || ''),
        runId: metadata.runId ? String(metadata.runId) : null,
        testName: String(metadata.testName || String(file.filename || '').split('/')[0] || 'Arşiv'),
        status: metadata.status || 'unknown',
        contentType: metadata.contentType || (kind === 'video' ? 'video/webm' : 'image/png'),
        length: file.length,
        createdAt: new Date(metadata.createdAt || file.uploadDate).toISOString(),
      };
    }));
  }
}

export function mongoObjectId(value) {
  if (!ObjectId.isValid(String(value || ''))) return null;
  return new ObjectId(String(value));
}
