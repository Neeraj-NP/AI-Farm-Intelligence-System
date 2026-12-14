// Saved server answers for working without internet (src/offline.js).
import { keep, readSaved, writeSaved, clearSaved, MAX_SAVED, downKey } from './offline';

const noAnswer = () => Promise.reject(Object.assign(new Error('Network Error'), { code: 'ERR_NETWORK' }));
const status = s => () => Promise.reject(Object.assign(new Error(`HTTP ${s}`), { response: { status: s, data: {} } }));

afterEach(() => {
  localStorage.clear();
  jest.restoreAllMocks();
});

test('a good answer is saved and comes back, with its time, when the server cannot be reached', async () => {
  jest.spyOn(Date, 'now').mockReturnValue(1765700000000);
  const fresh = await keep('mandi:onion:', () => Promise.resolve({ data: { price: 1800 } }));
  expect(fresh.data).toEqual({ price: 1800 });
  expect(fresh.savedAt).toBeUndefined();

  const saved = await keep('mandi:onion:', noAnswer);
  expect(saved).toEqual({ data: { price: 1800 }, savedAt: 1765700000000 });

  // a sleeping or broken gateway counts as unreachable too
  expect((await keep('mandi:onion:', status(503))).savedAt).toBe(1765700000000);
});

test('real answers from the server are not hidden behind an old copy', async () => {
  await keep('weather:pune:en', () => Promise.resolve({ data: { temp: 30 } }));
  await expect(keep('weather:pune:en', status(404))).rejects.toThrow('HTTP 404');
  await expect(keep('weather:pune:en', status(500))).rejects.toThrow('HTTP 500');
  // nothing saved yet: the error comes through
  await expect(keep('weather:delhi:en', noAnswer)).rejects.toThrow('Network Error');
});

test(`keeps at most ${MAX_SAVED} answers, dropping the oldest`, () => {
  for (let i = 0; i < MAX_SAVED + 5; i++) writeSaved(`k${i}`, { i }, 1000 + i);
  expect(readSaved('k0')).toBeNull();
  expect(readSaved('k4')).toBeNull();
  expect(readSaved('k5')).toEqual({ at: 1005, data: { i: 5 } });
  expect(readSaved(`k${MAX_SAVED + 4}`).data).toEqual({ i: MAX_SAVED + 4 });
  // saving the same key again replaces it rather than pushing another out
  writeSaved('k5', { i: 'new' }, 5000);
  expect(readSaved('k6')).not.toBeNull();
  // other settings on the phone are left alone
  localStorage.setItem('lang', 'hi');
  clearSaved();
  expect(readSaved(`k${MAX_SAVED + 4}`)).toBeNull();
  expect(localStorage.getItem('lang')).toBe('hi');
});

test('a full phone storage makes room by dropping old answers', () => {
  writeSaved('old', { a: 1 }, 1);
  writeSaved('newer', { a: 2 }, 2);
  const real = Storage.prototype.setItem;
  let fails = 1;
  jest.spyOn(Storage.prototype, 'setItem').mockImplementation(function (k, v) {
    if (k === 'saved:big' && fails-- > 0) throw new DOMException('full', 'QuotaExceededError');
    return real.call(this, k, v);
  });
  writeSaved('big', { a: 3 }, 3);
  expect(readSaved('big').data).toEqual({ a: 3 });
  expect(readSaved('old')).toBeNull();
  expect(readSaved('newer')).not.toBeNull();
});

test('the error text says "offline" only when the phone has no connection', () => {
  const spy = jest.spyOn(window.navigator, 'onLine', 'get');
  spy.mockReturnValue(false);
  expect(downKey()).toBe('common.offline');
  spy.mockReturnValue(true);
  expect(downKey()).toBe('common.backendDown');
});
