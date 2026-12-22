import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import { AppModule } from './../src/app.module';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User } from '../src/user/entities/user.entity';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

interface AuthContractFixture {
  schemaVersion: 'auth-contract-v1';
  source: 'synthetic';
  user: {
    emailLocalPart: string;
    emailDomain: string;
    usernamePrefix: string;
    password: string;
  };
}

function isAuthContractFixture(value: unknown): value is AuthContractFixture {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const fixture = value as Record<string, unknown>;
  if (fixture.schemaVersion !== 'auth-contract-v1' || fixture.source !== 'synthetic') {
    return false;
  }
  if (!fixture.user || typeof fixture.user !== 'object' || Array.isArray(fixture.user)) {
    return false;
  }
  const user = fixture.user as Record<string, unknown>;
  return (
    typeof user.emailLocalPart === 'string' &&
    typeof user.emailDomain === 'string' &&
    typeof user.usernamePrefix === 'string' &&
    typeof user.password === 'string'
  );
}

const rawAuthFixture: unknown = JSON.parse(
  readFileSync(
    resolve(__dirname, 'fixtures/integration/auth-contract.v1.json'),
    'utf8',
  ),
);
if (!isAuthContractFixture(rawAuthFixture)) {
  throw new Error('Unsupported or non-synthetic auth integration fixture.');
}
const authFixture = rawAuthFixture;
const fixtureScope = `${process.env.JEST_WORKER_ID ?? '0'}-${process.pid}`;
const fixtureEmail =
  `${authFixture.user.emailLocalPart}+${fixtureScope}` +
  `@${authFixture.user.emailDomain}`;
const fixtureUsername = `${authFixture.user.usernamePrefix}-${fixtureScope}`;

describe('Auth Contract (e2e)', () => {
  let app: INestApplication;
  let userRepository: Repository<User>;
  let jwtService: JwtService;
  let testUser: User;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    await app.init();

    userRepository = app.get(getRepositoryToken(User));
    jwtService = app.get(JwtService);
  });

  beforeEach(async () => {
    await userRepository.delete({ email: fixtureEmail });

    const hashedPassword = await bcrypt.hash(authFixture.user.password, 10);
    testUser = await userRepository.save({
      username: fixtureUsername,
      email: fixtureEmail,
      password: hashedPassword,
      is_active: true,
    });
  });

  afterEach(async () => {
    if (testUser?.id) await userRepository.delete(testUser.id);
  });

  afterAll(async () => {
    await app.close();
  });

  describe('POST /auth/login', () => {
    it('should login with valid credentials and return access_token', async () => {
      const response = await request(app.getHttpServer())
        .post('/auth/login')
        .send({
          email: fixtureEmail,
          password: authFixture.user.password,
        })
        .expect(200);

      expect(response.body).toHaveProperty('access_token');
      expect(response.body).toHaveProperty('user');
      expect(response.body.user.email).toBe(fixtureEmail);
      expect(response.body.user.username).toBe(fixtureUsername);
      expect(typeof response.body.access_token).toBe('string');
    });

    it('should reject invalid credentials', async () => {
      await request(app.getHttpServer())
        .post('/auth/login')
        .send({
          email: fixtureEmail,
          password: 'wrongpassword',
        })
        .expect(401);
    });

    it('should reject non-existent user', async () => {
      await request(app.getHttpServer())
        .post('/auth/login')
        .send({
          email: 'nonexistent@example.com',
          password: 'password',
        })
        .expect(401);
    });

    it('should reject inactive user', async () => {
      await userRepository.update(testUser.id, { is_active: false });

      await request(app.getHttpServer())
        .post('/auth/login')
        .send({
          email: fixtureEmail,
          password: authFixture.user.password,
        })
        .expect(401);
    });

    it('should expose CORS allow-origin and credentials for the frontend origin', async () => {
      const response = await request(app.getHttpServer())
        .options('/auth/login')
        .set('Origin', 'http://localhost:3000')
        .set('Access-Control-Request-Method', 'POST')
        .set('Access-Control-Request-Headers', 'content-type')
        .expect((res) => {
          if (!['200', '204'].includes(String(res.status))) {
            throw new Error(`Unexpected preflight status: ${res.status}`);
          }
        });

      expect(response.headers['access-control-allow-origin']).toBe(
        'http://localhost:3000',
      );
      expect(response.headers['access-control-allow-credentials']).toBe('true');
    });
  });

  describe('GET /auth/me', () => {
    let accessToken: string;

    beforeEach(async () => {
      const loginResponse = await request(app.getHttpServer())
        .post('/auth/login')
        .send({
          email: fixtureEmail,
          password: authFixture.user.password,
        });

      accessToken = loginResponse.body.access_token;
    });

    it('should return user profile with valid token', async () => {
      const response = await request(app.getHttpServer())
        .get('/auth/me')
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(200);

      expect(response.body).toHaveProperty('id');
      expect(response.body).toHaveProperty('username', fixtureUsername);
      expect(response.body).toHaveProperty('email', fixtureEmail);
      expect(response.body).toHaveProperty('is_active', true);
      expect(response.body).not.toHaveProperty('password');
    });

    it('should reject request without token', async () => {
      await request(app.getHttpServer()).get('/auth/me').expect(401);
    });

    it('should reject request with invalid token', async () => {
      await request(app.getHttpServer())
        .get('/auth/me')
        .set('Authorization', 'Bearer invalid-token')
        .expect(401);
    });
  });

  describe('GET /auth/session', () => {
    let accessToken: string;

    beforeEach(async () => {
      const loginResponse = await request(app.getHttpServer())
        .post('/auth/login')
        .send({
          email: fixtureEmail,
          password: authFixture.user.password,
        });

      accessToken = loginResponse.body.access_token;
    });

    it('should return the current session with valid token', async () => {
      const response = await request(app.getHttpServer())
        .get('/auth/session')
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(200);

      expect(response.body).toHaveProperty('id');
      expect(response.body).toHaveProperty('username', fixtureUsername);
      expect(response.body).toHaveProperty('email', fixtureEmail);
      expect(response.body).toHaveProperty('is_active', true);
      expect(response.body).not.toHaveProperty('password');
    });

    it('should return AUTH_TOKEN_INVALID for an invalid token', async () => {
      const response = await request(app.getHttpServer())
        .get('/auth/session')
        .set('Authorization', 'Bearer invalid-token')
        .expect(401);

      expect(response.body.code).toBe('AUTH_TOKEN_INVALID');
    });

    it('should return AUTH_SESSION_EXPIRED for an expired token', async () => {
      const expiredToken = jwtService.sign(
        {
          email: fixtureEmail,
          sub: testUser.id,
          username: fixtureUsername,
          role: 'USER',
          scopes: [],
        },
        { expiresIn: '-1s' },
      );

      const response = await request(app.getHttpServer())
        .get('/auth/session')
        .set('Authorization', `Bearer ${expiredToken}`)
        .expect(401);

      expect(response.body.code).toBe('AUTH_SESSION_EXPIRED');
    });
  });

  describe('POST /auth/logout', () => {
    let accessToken: string;

    beforeEach(async () => {
      const loginResponse = await request(app.getHttpServer())
        .post('/auth/login')
        .send({
          email: fixtureEmail,
          password: authFixture.user.password,
        });

      accessToken = loginResponse.body.access_token;
    });

    it('should logout with valid token', async () => {
      const response = await request(app.getHttpServer())
        .post('/auth/logout')
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(200);

      expect(response.body).toHaveProperty(
        'message',
        'Logged out successfully',
      );
    });

    it('should reject logout without token', async () => {
      await request(app.getHttpServer()).post('/auth/logout').expect(401);
    });
  });

  describe('Auth Contract Consistency', () => {
    it('should use consistent token field name across endpoints', async () => {
      const loginResponse = await request(app.getHttpServer())
        .post('/auth/login')
        .send({
          email: fixtureEmail,
          password: authFixture.user.password,
        });

      // Verify token field name is 'access_token'
      expect(loginResponse.body).toHaveProperty('access_token');
      expect(loginResponse.body).not.toHaveProperty('token');

      // Use the same token for subsequent requests
      const token = loginResponse.body.access_token;

      // Verify /auth/me works with the same token
      await request(app.getHttpServer())
        .get('/auth/me')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      // Verify /auth/logout works with the same token
      await request(app.getHttpServer())
        .post('/auth/logout')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);
    });

    it('should have consistent user profile structure', async () => {
      const loginResponse = await request(app.getHttpServer())
        .post('/auth/login')
        .send({
          email: fixtureEmail,
          password: authFixture.user.password,
        });

      const loginUserData = loginResponse.body.user;

      const profileResponse = await request(app.getHttpServer())
        .get('/auth/me')
        .set('Authorization', `Bearer ${loginResponse.body.access_token}`)
        .expect(200);

      const profileUserData = profileResponse.body;

      // Both should have the same structure
      expect(loginUserData).toHaveProperty('id');
      expect(loginUserData).toHaveProperty('username');
      expect(loginUserData).toHaveProperty('email');
      expect(loginUserData).toHaveProperty('is_active');

      expect(profileUserData).toHaveProperty('id');
      expect(profileUserData).toHaveProperty('username');
      expect(profileUserData).toHaveProperty('email');
      expect(profileUserData).toHaveProperty('is_active');

      // Values should match
      expect(loginUserData.id).toBe(profileUserData.id);
      expect(loginUserData.username).toBe(profileUserData.username);
      expect(loginUserData.email).toBe(profileUserData.email);
    });
  });
});
