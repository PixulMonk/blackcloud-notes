import { Request, Response } from 'express';

import { buildRes, buildMockUser } from '../../src/lib/testHelpers';
import router from '../../src/routes/auth.route';
import { getProtectedDEK } from '../../src/controllers/auth.controller';
import { protectRoute } from '../../src/middleware/auth.middleware';

jest.mock('../../src/models/user.model');
jest.mock('../../src/mailer/emailClient');

describe('Protected DEK', () => {
  test('returns the signed-in user\'s protected DEK', async () => {
    const res = buildRes();
    const req = { user: buildMockUser() };

    getProtectedDEK(req as unknown as Request, res as Response, jest.fn());
    await new Promise(process.nextTick);

    expect(res.json).toHaveBeenCalledWith({
      success: true,
      protectedDEK: req.user.protectedDEK,
    });
  });

  test.each(['/protected-dek', '/resend-verification'])(
    '%s requires a session',
    (path) => {
      const layer = (router as any).stack.find(
        (l: any) => l.route?.path === path,
      );

      expect(layer.route.stack.map((s: any) => s.handle)).toContain(
        protectRoute,
      );
    },
  );
});
