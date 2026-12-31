import { randomUUID } from 'node:crypto';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, DeleteCommand, GetCommand, PutCommand, QueryCommand } from '@aws-sdk/lib-dynamodb';
import { LambdaClient, InvokeCommand } from '@aws-sdk/client-lambda';
import { S3Client, GetObjectCommand, PutObjectCommand, CopyObjectCommand, HeadObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { HttpError } from './core.mjs';
import { platformOwner } from './platform.mjs';

export function awsServices(env) {
  const db = DynamoDBDocumentClient.from(new DynamoDBClient({}));
  const lambda = new LambdaClient({});
  const s3 = new S3Client({ requestChecksumCalculation: 'WHEN_REQUIRED', responseChecksumValidation: 'WHEN_REQUIRED' });
  const TableName = env.WORKSPACE_TABLE;
  const Bucket = env.ARTIFACT_BUCKET;
  const key = (user, type, id) => ({ pk: user, sk: type + '#' + id });
  const publicItem = ({ pk, sk, ...item }) => item;
  const conflict = (error) => {
    if (error.name === 'ConditionalCheckFailedException') throw new HttpError(409, 'This item changed. Reload it and try again.');
    throw error;
  };
  const services = {
    store: {
      async list(user, type) {
        const items = [];
        let cursor;
        do {
          const page = await db.send(new QueryCommand({
            TableName, KeyConditionExpression: 'pk = :pk AND begins_with(sk, :prefix)',
            ExpressionAttributeValues: { ':pk': user, ':prefix': type + '#' },
            ExclusiveStartKey: cursor,
          }));
          items.push(...page.Items.map(publicItem));
          cursor = page.LastEvaluatedKey;
        } while (cursor);
        return items;
      },
      async get(user, type, id) {
        const { Item } = await db.send(new GetCommand({ TableName, Key: key(user, type, id), ConsistentRead: true }));
        return Item && publicItem(Item);
      },
      async save(user, type, item, version) {
        const next = { ...item, version: version + 1 };
        await db.send(new PutCommand({
          TableName, Item: { ...key(user, type, item.id), ...next },
          ConditionExpression: version ? 'version = :version' : 'attribute_not_exists(sk)',
          ...(version && { ExpressionAttributeValues: { ':version': version } }),
        })).catch(conflict);
        return next;
      },
      async remove(user, type, id, version) {
        await db.send(new DeleteCommand({
          TableName, Key: key(user, type, id), ConditionExpression: 'version = :version',
          ExpressionAttributeValues: { ':version': version },
        })).catch(conflict);
      },
    },
    files: {
      async upload(user) {
        const id = randomUUID();
        return { id, url: await getSignedUrl(s3, new PutObjectCommand({ Bucket, Key: `staging/${user}/${id}` }), { expiresIn: 300 }) };
      },
      async confirm(user, id) {
        try {
          const stagedKey = `staging/${user}/${id}`;
          const { ContentLength, ETag } = await s3.send(new HeadObjectCommand({ Bucket, Key: stagedKey }));
          if (ContentLength > 25 * 1024 * 1024) throw new HttpError(400, 'Choose a file of 25 MB or less.');
          const artifactId = randomUUID();
          await s3.send(new CopyObjectCommand({
            Bucket, Key: `files/${user}/${artifactId}`, CopySource: Bucket + '/' + stagedKey, CopySourceIfMatch: ETag,
          }));
          return { id: artifactId, bytes: ContentLength };
        } catch (error) {
          if (error.$metadata?.httpStatusCode === 404 || error.$metadata?.httpStatusCode === 403) {
            throw new HttpError(400, 'The upload could not be found.');
          }
          throw error;
        }
      },
      async download(user, id, filename) {
        const encoded = encodeURIComponent(filename).replace(/['()*]/g, (char) => '%' + char.charCodeAt(0).toString(16));
        return getSignedUrl(s3, new GetObjectCommand({
          Bucket, Key: `files/${user}/${id}`,
          ResponseContentDisposition: "attachment; filename*=UTF-8''" + encoded,
          ResponseContentType: 'application/octet-stream',
        }), { expiresIn: 60 });
      },
      async cleanup(user, id) {
        await s3.send(new DeleteObjectCommand({ Bucket, Key: `files/${user}/${id}` }));
      },
    },
    portable: {
      async download(id, version) {
        const Key = `apps/${id}/releases/${version}/app.wehrion.json`;
        const location = await getSignedUrl(s3, new GetObjectCommand({
          Bucket: env.DEPLOY_BUCKET, Key,
          ResponseContentDisposition: `attachment; filename="${id}-${version}.wehrion.json"`,
          ResponseContentType: 'application/json',
        }), { expiresIn: 60 });
        return { location };
      },
    },
    async invoke(installed, event) {
      const response = await lambda.send(new InvokeCommand({
        FunctionName: installed.functionArn,
        Payload: Buffer.from(JSON.stringify(event)),
      }));
      if (response.FunctionError) throw new HttpError(502, 'The app failed.');
      return JSON.parse(Buffer.from(response.Payload).toString());
    },
  };
  services.catalog = {
    list: () => services.store.list(platformOwner, 'apps'),
    get: (id) => services.store.get(platformOwner, 'apps', id),
  };
  return services;
}
