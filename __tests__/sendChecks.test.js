import { fileStatus, oversizedFiles } from '../sendChecks';

const parts = [{ files: [{ name: 'a', size: 30 * 1024 * 1024 }] }];

test('file limit follows the server boost tier', () => {
  expect(oversizedFiles(parts, 0)).toHaveLength(1);
  expect(oversizedFiles(parts, 2)).toHaveLength(0);
  expect(oversizedFiles(parts, undefined)).toHaveLength(0);
});

test('red for certain failures, blue for possible ones', () => {
  const size = 30 * 1024 * 1024;
  expect(fileStatus(size, 0)).toBe('error');
  expect(fileStatus(size, 2)).toBe('');
  expect(fileStatus(size, undefined)).toBe('warn');
  expect(fileStatus(101 * 1024 * 1024, undefined)).toBe('error');
});
