import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isHttpsUrl } from './media';

test('video URL validation accepts HTTPS references and rejects missing, malformed, or non-HTTPS values', () => {
  assert.equal(isHttpsUrl('https://video.example/watch?id=1'), true);
  assert.equal(isHttpsUrl(''), false);
  assert.equal(isHttpsUrl('http://video.example/watch'), false);
  assert.equal(isHttpsUrl('file:///tmp/video.mp4'), false);
  assert.equal(isHttpsUrl('https://'), false);
  assert.equal(isHttpsUrl('not a URL'), false);
});
