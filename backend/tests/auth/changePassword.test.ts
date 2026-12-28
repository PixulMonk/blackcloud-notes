import bcrypt from 'bcrypt';
import mongoose from 'mongoose';

import { buildRes, buildMockUser } from '../../src/lib/testHelpers';
import { changePassword } from '../../src/controllers/auth.controller';
import { User } from '../../src/models/user.model';
import { generateTokenAndSetCookie } from '../../src/utils/generateTokenAndSetCookie';

jest.mock('bcrypt');
jest.mock('../../src/models/user.model');
jest.mock('../../src/mailer/emails');
jest.mock('../../src/mailer/emailClient');
jest.mock('../../src/utils/generateTokenAndSetCookie');

describe('Change Password Controller', () => {
  const userId = new mongoose.Types.ObjectId();
  let req: any;
  let res: any;
  let next: jest.Mock;
  let mockUser: any;

  const run = async () => {
    await changePassword(req, res, next);
    // Runs after every pending promise step in the controller has finished.
    await new Promise(setImmediate);
  };

  beforeEach(() => {
    jest.clearAllMocks();
    req = {
      user: { _id: userId },
      body: {
        currentAuthToken: 'current-auth-token',
        newAuthToken: 'new-auth-token',
        newProtectedDEK: 'new-protected-dek',
        newArgon2Salt: 'new-argon2-salt',
        argon2Params: buildMockUser().argon2Params,
      },
    };
    res = buildRes();
    next = jest.fn();
    mockUser = {
      ...buildMockUser(),
      _id: userId,
      tokenVersion: 3,
      save: jest.fn().mockResolvedValue(undefined),
    };
    (User.findById as jest.Mock).mockResolvedValue(mockUser);
    (bcrypt.compare as jest.Mock).mockResolvedValue(true);
    (bcrypt.hash as jest.Mock).mockResolvedValue('$2b$12$newhashedtoken');
  });

  test('raises the token version and gives this session a new cookie', async () => {
    await run();

    expect(mockUser.tokenVersion).toBe(4);
    expect(generateTokenAndSetCookie).toHaveBeenCalledWith(
      res,
      userId.toString(),
      4,
    );
    expect(res.status).toHaveBeenCalledWith(200);
  });

  test('changes nothing when the current password is wrong', async () => {
    (bcrypt.compare as jest.Mock).mockResolvedValue(false);
    await run();

    expect(mockUser.tokenVersion).toBe(3);
    expect(mockUser.save).not.toHaveBeenCalled();
    expect(generateTokenAndSetCookie).not.toHaveBeenCalled();
  });
});
