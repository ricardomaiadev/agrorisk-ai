import { expect, it } from 'vitest';
import { buildConversationWindow } from './ai.conversations.service.js';
import {
  assertEmptyConversationQuery,
  parseConversationId,
  parseConversationListQuery,
  parseConversationMessage,
  parseCreateConversation,
  parseRunsQuery,
} from './ai.conversations.validation.js';

const id = 'abcdef01-1111-4111-8111-111111111111';

it('accepts the conversation, message and list boundaries', () => {
  expect(parseConversationId(id)).toBe(id);
  expect(
    parseCreateConversation({ title: ' título ', activeAreaId: null }),
  ).toEqual({ title: 'título', activeAreaId: null });
  expect(
    parseConversationMessage({
      content: 'x'.repeat(2000),
      activeAnalysisId: id,
      allowPersistSnapshot: true,
    }),
  ).toMatchObject({
    activeAnalysisId: id,
    allowPersistSnapshot: true,
  });
  expect(parseConversationListQuery({})).toEqual({ limit: 20 });
  expect(parseRunsQuery({ limit: '50', conversationId: id })).toEqual({
    limit: 50,
    conversationId: id,
  });
});

it.each(['', ' ', 'in\0valid', 'x'.repeat(2001)])(
  'rejects invalid message content %s',
  (content) => {
    expect(() => parseConversationMessage({ content })).toThrow();
  },
);

it('rejects malformed IDs, unknown fields, invalid title, consent and limits', () => {
  expect(() => parseCreateConversation({ title: 'x'.repeat(121) })).toThrow();
  expect(() => parseCreateConversation({ activeAreaId: 'x' })).toThrow();
  expect(() => parseConversationId(`${id}\0`)).toThrow();
  expect(() =>
    parseConversationMessage({ content: 'x', allowPersistSnapshot: 'true' }),
  ).toThrow();
  expect(() =>
    parseConversationMessage({ content: 'x', unknown: 1 }),
  ).toThrow();
  expect(() => assertEmptyConversationQuery({ unknown: 1 })).toThrow();
  expect(() => parseRunsQuery({ conversationId: 'invalid' })).toThrow();
  for (const limit of ['0', '51', '1\0', ['1', '2'], '1e1', '1\n']) {
    expect(() => parseConversationListQuery({ limit })).toThrow();
  }
});

it('loads at most eleven historical messages (reserving slot for current) and truncates oldest text within the character budget', () => {
  const rows = Array.from({ length: 14 }, (_, index) => ({
    role: 'user' as const,
    content: String(index),
  }));
  expect(buildConversationWindow(rows).map(({ content }) => content)).toEqual(
    rows
      .slice(0, 11)
      .reverse()
      .map(({ content }) => content),
  );
  expect(
    buildConversationWindow([
      { role: 'assistant', content: 'x'.repeat(15_995) },
      { role: 'user', content: 'truncado' },
      { role: 'user', content: 'ignorado' },
    ]).map(({ content }) => content),
  ).toEqual(['ncado', 'x'.repeat(15_995)]);
});
