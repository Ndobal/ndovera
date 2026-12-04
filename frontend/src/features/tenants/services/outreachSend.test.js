import { sendOutreachNow } from './tenantApi';

const reply = body => Promise.resolve({ ok: true, status: 200, json: async () => ({ success: true, ...body }) });

afterEach(() => { delete global.fetch; });

test('send now keeps calling round by round until no schools are left, adding up the totals', async () => {
  global.fetch = jest.fn()
    .mockImplementationOnce(() => reply({ sent: 8, failed: 0, skipped: 0, remaining: 12, errors: [] }))
    .mockImplementationOnce(() => reply({ sent: 7, failed: 1, skipped: 0, remaining: 4, errors: [{ email: 'bad@x.ng', error: 'invalid recipient' }] }))
    .mockImplementationOnce(() => reply({ sent: 3, failed: 0, skipped: 1, remaining: 0, errors: [] }));
  const progress = [];
  const result = await sendOutreachNow({ ids: [] }, event => progress.push(event));
  expect(global.fetch).toHaveBeenCalledTimes(3);
  expect(result).toMatchObject({ sent: 18, failed: 1, skipped: 1, stopped: false });
  expect(result.errors).toEqual([{ email: 'bad@x.ng', error: 'invalid recipient' }]);
  expect(progress[0]).toMatchObject({ type: 'progress', total: 20, processed: 8 });
  expect(progress[progress.length - 1]).toMatchObject({ type: 'complete', processed: 20 });
});

test('send now stops at once when the mailbox fails, and says why', async () => {
  global.fetch = jest.fn()
    .mockImplementationOnce(() => reply({ sent: 2, failed: 0, skipped: 0, remaining: 10, errors: [], stopped: true, reason: 'the mailbox could not send: Zoho sign-in failed' }));
  const result = await sendOutreachNow({ ids: [] });
  expect(global.fetch).toHaveBeenCalledTimes(1);
  expect(result).toMatchObject({ sent: 2, stopped: true, reason: 'the mailbox could not send: Zoho sign-in failed' });
});
