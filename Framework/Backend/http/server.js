/**
 * @license
 * Copyright 2019-2020 CERN and copyright holders of ALICE O2.
 * See http://alice-o2.web.cern.ch/copyright for details of the copyright holders.
 * All rights not expressly granted are reserved.
 *
 * This software is distributed under the terms of the GNU General Public
 * License v3 (GPL Version 3), copied verbatim in the file "COPYING".
 *
 * In applying this license CERN does not waive the privileges and immunities
 * granted to it by virtue of its status as an Intergovernmental Organization
 * or submit itself to any jurisdiction.
 */

const assert = require('assert');
const fs = require('fs');
const http = require('http');
const https = require('https');
const express = require('express');
const helmet = require('helmet');
const O2TokenService = require('./../services/O2TokenService.js');
const OpenId = require('./openid.js');
const path = require('path');
const url = require('url');
const { LogManager } = require('../log/LogManager');
const { buildUrl } = require('./buildUrl.js');

/**
 * Query parameters set only by the server
 */
const AUTH_QUERY_PARAMS = ['personid', 'name', 'username', 'access', 'token'];

/**
 * HTTPS server verifies identity using OpenID Connect and provides REST API.
 * Each request is authenticated with JWT token.
 * @author Adam Wegrzynek <adam.wegrzynek@cern.ch>
 */
class HttpServer {
  /**
   * Sets up the server, routes and binds HTTP and HTTPS sockets.
   * @param {object} httpConfig - configuration of HTTP server
   * @param {object} [jwtConfig] - configuration of JWT
   * @param {object} [connectIdConfig] - configuration of OpenID Connect
   */
  constructor(httpConfig, jwtConfig, connectIdConfig = null) {
    assert(httpConfig, 'Missing config');
    assert(httpConfig.port, 'Missing config value: port');
    httpConfig.tls = !httpConfig.tls ? false : httpConfig.tls;
    httpConfig.hostname = !httpConfig.hostname ? 'localhost' : httpConfig.hostname;
    this.limit = !httpConfig.limit ? '100kb' : httpConfig.limit;

    this.app = express();

    if (process.env.NODE_ENV === 'production') {
      this.app.set('trust proxy', true);
    }

    this.configureHelmet(httpConfig);

    this.o2TokenService = new O2TokenService(jwtConfig);
    if (connectIdConfig) {
      this.openid = new OpenId(connectIdConfig);
      this.openid.createIssuer().catch(() => process.exit(1));
      this.ipAddressWhitelist = !connectIdConfig.sa_whitelist ? '127.0.0.1' : connectIdConfig.sa_whitelist;
      this.serviceAccountRole = !connectIdConfig.sa_role ? 'service-account' : connectIdConfig.sa_role;
    }
    this.specifyRoutes();

    if (httpConfig.tls) {
      assert(httpConfig.key, 'Missing HTTP config value: key');
      assert(httpConfig.cert, 'Missing HTTP config value: cert');
      const credentials = {
        key: fs.readFileSync(httpConfig.key),
        cert: fs.readFileSync(httpConfig.cert),
      };
      this.server = https.createServer(credentials, this.app);
      this.enableHttpRedirect();
      this.port = httpConfig.portSecure;
    } else {
      this.server = http.createServer(this.app);
      this.port = httpConfig.port;
    }

    const autoListenFlag = 'autoListen';

    if (!Object.prototype.hasOwnProperty.call(httpConfig, autoListenFlag) || httpConfig[autoListenFlag]) {
      this.listen();
    }

    /**
     * Map to keep track of similar logs by key
     * @key {string} - combination of IP address, error name and message
     * @value {object.count} - count of occurrences of the same error by the same key
     * @value {object.lastLoggedTimestamp} - timestamp of the last log of the same error by the same key
     */
    this._jwtErrorsByIp = new Map();
    this.logger = LogManager.getLogger(`${process.env.npm_config_log_label ?? 'framework'}/server`);
  }

  /**
   * Starts the server listening for connections.
   * @return {Promise} - resolves when server is listening
   */
  listen() {
    return new Promise((resolve, reject) => {
      this.server.listen(this.port, (err) => {
        if (err) {
          reject(err);
        } else {
          this.logger.infoMessage(`Server listening on port ${this.port}`);
          resolve();
        }
      });
    });
  }

  /**
   * Returns the bound `address`, the address `family` name, and `port` of the
   * server as reported by the operating system if listening on an IP socket
   * (useful to find which port was assigned when getting an OS-assigned address):
   * { port: 12346, family: 'IPv4', address: '127.0.0.1' }. For a server listening
   * on a pipe or Unix domain socket, the name is returned as a string.
   * @return {(object|string)} The address of the server
   */
  address() {
    return this.server.address();
  }

  /**
   * Stops the server from accepting new connections and keeps existing connections.
   * This function is asynchronous, the server is finally closed when all connections
   * are ended and the server emits a 'close' event.
   * @return {Promise} - resolves when server is closed
   */
  close() {
    return new Promise((resolve, reject) => {
      this.server.close((err) => {
        if (err) {
          reject(err);
        } else {
          resolve();
        }
      });
    });
  }

  /**
   * Configures Helmet rules to increase web app security
   * @param {object} config - configuration of HTTP server
   * @param {string} config.hostname whitelisted hostname for websocket connection
   * @param {number} config.port secure port number
   * @param {list} config.iframeCsp list of URLs for frame-src CSP
   * @param {boolean} config.allow allow unsafe-eval in CSP
   * @param {boolean} config.allowIframeCsp allow iframe embedding from given URLs
   */
  configureHelmet({ hostname, port, iframeCsp = [], allow = false, allowIframeCsp = false }) {
    const API_PATH = /^\/api(\/|$)/;

    // Every response (both documents e.g. html and JSON)

    // Sets "Strict-Transport-Security: max-age=5184000 (60 days) (stick to HTTPS)
    this.app.use(helmet.hsts({
      maxAge: 5184000,
    }));
    this.app.use(helmet.referrerPolicy({ policy: 'same-origin' }));
    // Matters most on JSON; no sniffing
    this.app.use(helmet.xContentTypeOptions());
    // Sets "X-XSS-Protection: 1; mode=block"
    this.app.use(helmet.xssFilter());
    // Removes X-Powered-By header
    this.app.use(helmet.hidePoweredBy());
    // Disable DNS prefetching
    this.app.use(helmet.dnsPrefetchControl());

    // Documents only
    const pageSecurity = express.Router();
    pageSecurity.use(
      // Sets "X-Frame-Options: DENY" (doesn't allow to be in any iframe)
      helmet.frameguard({ action: 'deny' }),
      helmet.contentSecurityPolicy({
        directives: {
          /* eslint-disable */
          defaultSrc: ["'self'", "data:", hostname + ':*'],
          ...(allowIframeCsp && { imgSrc: ["'self'", "data:", "blob:"] }),
          scriptSrc: ["'self'", ...(allow ? ["'unsafe-eval'"] : [])],
          styleSrc: ["'self'", "'unsafe-inline'"],
          connectSrc: ["'self'", 'http://' + hostname + ':' + port, 'https://' + hostname, 'wss://' + hostname, 'ws://' + hostname + ':' + port],
          upgradeInsecureRequests: null,
          frameSrc: iframeCsp
          /* eslint-enable */
        },
      }),
    );

    const apiSecurity = helmet.contentSecurityPolicy({
      useDefaults: false,
      directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] },
    });

    this.app.use((req, res, next) => (
      API_PATH.test(req.path) ?
        apiSecurity :
        pageSecurity)(req, res, next));
  }

  /**
   * Specified routes and their callbacks.
   */
  specifyRoutes() {
    // Routes of authorization
    if (this.openid) {
      this.app.get('/', (req, res, next) => this.ident(req, res, next));
      this.app.get('/callback', (req, res) => this.identCallback(req, res));
    } else {
      this.app.get('/', (req, res, next) => this.addDefaultUserData(req, res, next));
    }

    // Mounted before the API routers so these routes skip JWT verification
    this.routerAuth = express.Router();
    this.routerAuth.get('/login', (req, res) => this.startLogin(req, res));
    if (this.openid) {
      this.routerAuth.get('/callback', (req, res) => this.identCallback(req, res));
    }
    this.app.use('/api/auth', this.routerAuth);

    // Router for static files (can grow with addStaticPath)

    this.routerStatics = express.Router();
    this.addStaticPath(path.join(__dirname, '../../Frontend'));
    this.addStaticPath(path.join(require.resolve('mithril'), '..'), 'mithril');
    this.app.use(this.routerStatics);

    // Router for public API (can grow with get, post and delete)

    this.routerPublic = express.Router();
    this.routerPublic.use(async (req, _res, next) => {
      try {
        this.jwtAuthenticate(req);
      } catch {
        // User is simply not authenticated
      }
      next();
    });
    this.routerPublic.use(express.json({ limit: this.limit })); // Parse json body for API calls
    this.app.use('/api', this.routerPublic);

    // Router for secure API (can grow with get, post and delete)

    this.router = express.Router();
    this.router.use(this.jwtVerify.bind(this));
    this.router.use(express.json({ limit: this.limit })); // Parse json body for API calls
    this.app.use('/api', this.router);

    // Catch-all if no controller handled request
    this.app.use('/api', (req, res, next) => {
      this.logger.warnMessage(`Page was not found: ${this._parseOriginalUrl(req)}`);
      res.status(404).json({
        error: '404 - Page not found',
        message: 'The requested URL was not found on this server.',
      });
    });

    this.app.use((req, res, next) => {
      this.logger.warnMessage(`Page was not found: ${this._parseOriginalUrl(req)}`);
      res.status(404).sendFile(path.join(__dirname, '../../Frontend/404.html'));
    });

    // Error handler when an API controller crashes
    this.app.use('/api', (err, req, res, next) => {
      this.logger.errorMessage(`Request ${this._parseOriginalUrl(req)} failed: ${err.message || err}`);
      this.logger.trace(err);

      if (process.env.NODE_ENV === 'development') {
        res.status(500).json({
          error: err,
        });
      } else {
        res.status(500).json({
          error: '500 - Server error',
          message: 'Something went wrong, please try again or contact an administrator.',
        });
      }
    });

    // Error handler when a controller crashes
    this.app.use((err, req, res, next) => {
      this.logger.errorMessage(`Request ${this._parseOriginalUrl(req)} failed: ${err.message || err}`);
      this.logger.trace(err);
      res.status(500).sendFile(path.join(__dirname, '../../Frontend/500.html'));
    });
  }

  /**
   * Adds default user details when skipping OAuth flow
   * @param {Request} req - Express Request object
   * @param {Response} res - Express Response object
   * @param {object} next - serves static paths
   * @return {object} redirection
   */
  addDefaultUserData(req, res, next) {
    const { query } = req;
    if (!query.token) {
      query.personid = 0;
      query.username = 'anonymous';
      query.name = 'Anonymous';
      query.access = 'admin';
      query.token = this.o2TokenService.generateToken(query.personid, query.username, query.name, query.access);

      return res.redirect(buildUrl('/', query));
    }
    return this.ident(req, res, next);
  }

  /**
   * Starts a fresh login (/api/auth/login), ignoring any session parameters in the query.
   * The rest of the query is passed back to "/" once logged in.
   * @param {Request} req - Express Request object
   * @param {Response} res - Express Response object
   * @return {object} redirection
   */
  startLogin(req, res) {
    const query = Object.fromEntries(Object.entries(req.query)
      .filter(([key]) => !AUTH_QUERY_PARAMS.includes(key)));

    if (this.openid) {
      const state = Buffer.from(JSON.stringify(query)).toString('base64');
      return res.redirect(this.openid.getAuthUrl(state));
    }
    return this.addDefaultUserData({ query }, res);
  }

  /**
   * Serves local static file or directory under defined URI
   * @param {string} localPath - local directory to be served
   * @param {string} [uriPath] - URI path (default path is "/")
   */
  addStaticPath(localPath, uriPath) {
    if (!fs.existsSync(localPath)) {
      throw new Error(`static path ${localPath} does not exist`);
    }
    if (uriPath) {
      this.routerStatics.use(url.resolve('/', uriPath), express.static(localPath));
    } else {
      this.routerStatics.use(express.static(localPath));
    }
  }

  /**
   * Adds GET route using express router, the path will be prefix with "/api"
   * By default verifies JWT token unless public options is provided
   * @param {string} path         - path that the callback will be bound to
   * @param {object} callbacks   - method that handles request and response: function(req, res);
   *                                token should be passed as req.query.token;
   *                                more on req: https://expressjs.com/en/api.html#req
   *                                more on res: https://expressjs.com/en/api.html#res
   * @param {object} [callbacks.options={}] - additional options
   * @param {boolean} [callbacks.options.public] - true to remove token verification
   */
  get(path, ...callbacks) {
    this._all('get', path, ...callbacks);
  }

  /**
   * Adds POST route using express router, the path will be prefix with "/api"
   * By default verifies JWT token unless public options is provided
   * @param {string} path         - path that the callback will be bound to
   * @param {void} callbacks   - method that handles request and response: function(req, res);
   *                                token should be passed as req.query.token;
   *                                more on req: https://expressjs.com/en/api.html#req
   *                                more on res: https://expressjs.com/en/api.html#res
   * @param {object} [callbacks.options={}] - additional options
   * @param {boolean} [callbacks.options.public] - true to remove token verification
   */
  post(path, ...callbacks) {
    this._all('post', path, ...callbacks);
  }

  /**
   * Adds PUT route using express router, the path will be prefix with "/api"
   * By default verifies JWT token unless public options is provided
   * @param {string} path         - path that the callback will be bound to
   * @param {void} callbacks   - method that handles request and response: function(req, res);
   *                                token should be passed as req.query.token;
   *                                more on req: https://expressjs.com/en/api.html#req
   *                                more on res: https://expressjs.com/en/api.html#res
   * @param {object} [callbacks.options={}] - additional options
   * @param {boolean} [callbacks.options.public] - true to remove token verification
   */
  put(path, ...callbacks) {
    this._all('put', path, ...callbacks);
  }

  /**
   * Adds PATCH route using express router, the path will be prefix with "/api"
   * By default verifies JWT token unless public options is provided
   * @param {string} path         - path that the callback will be bound to
   * @param {void} callbacks   - method that handles request and response: function(req, res);
   *                                token should be passed as req.query.token;
   *                                more on req: https://expressjs.com/en/api.html#req
   *                                more on res: https://expressjs.com/en/api.html#res
   * @param {object} [callbacks.options={}] - additional options
   * @param {boolean} [callbacks.options.public] - true to remove token verification
   */
  patch(path, ...callbacks) {
    this._all('patch', path, ...callbacks);
  }

  /**
   * Adds DELETE route using express router, the path will be prefix with "/api"
   * By default verifies JWT token unless public options is provided
   * @param {string} path         - path that the callback will be bound to
   * @param {void} callbacks   - method that handles request and response: function(req, res);
   *                                token should be passed as req.query.token;
   *                                more on req: https://expressjs.com/en/api.html#req
   *                                more on res: https://expressjs.com/en/api.html#res
   * @param {object} [callbacks.options={}] - additional options
   * @param {boolean} [callbacks.options.public] - true to remove token verification
   */
  delete(path, ...callbacks) {
    this._all('delete', path, ...callbacks);
  }

  /**
   * Adds an route to the express router, the path will be prefix with "/api"
   * By default verifies JWT token unless public options is provided
   * @param {string} method       - http method to use
   * @param {string} path         - path that the callback will be bound to
   * @param {function[]} callbacks - method or array of methods that handles request
   *                                and response: function(req, res); token should
   *                                be passed as req.query.token;
   *                                more on req: https://expressjs.com/en/api.html#req
   *                                more on res: https://expressjs.com/en/api.html#res
   * @param {object} [callbacks.options={}] - additional options
   * @param {boolean} [callbacks.options.public] - true to remove token verification
   */
  _all(method, path, ...callbacks) {
    let options = {};
    if (typeof callbacks.slice(-1).pop() !== 'function') {
      options = callbacks.pop();
    }

    if (options.public) {
      this.routerPublic[method](path, ...callbacks);
      return;
    }

    this.router[method](path, ...callbacks);
  }

  /**
   * Redirects HTTP to HTTPS.
   */
  enableHttpRedirect() {
    this.app.use((req, res, next) => {
      if (!req.secure) {
        return res.redirect(`https://${req.headers.host}${req.url}`);
      }
      next();
    });
  }

  /**
   * Handles authentication flow (default path of the app: '/')
   * - If JWT query.token is valid it grants the access to the application
   * - Redirects to the OpenID flow otherwise, and sets the current state of URL
   * @param {object} req - HTTP request
   * @param {object} res - HTTP response
   * @param {object} next - serves static paths when OpenId succeeds
   */
  ident(req, res, next) {
    const { query } = req; // User's arguments
    const { token } = req.query;

    if (token) {
      try {
        this.o2TokenService.verify(req.query.token);
        next();
        return;
      } catch (error) {
        this.logger.debugMessage(`${error.name} : ${error.message}`);
        res.status(403).json({ message: error.name });
        return;
      }
    }
    // Redirects to the OpenID flow
    const state = Buffer.from(JSON.stringify(query)).toString('base64');
    return res.redirect(this.openid.getAuthUrl(state));
  }

  /**
   * Permit service accounts that holds given role and access from restricted IP address rage
   * @param {object} details Account details from unser info endpoint
   * @param {string} headers HTTP headers including 'X-Forwarded-For' that is actual client IP address set by nginx
   * @throws {Error} When service account is not allowed to access
   * @returns true if service account has permission to access the app, false when this is normal account
   */
  isAuthorizedServiceAccount(details, headers) {
    if ('cern_person_id' in details) {
      return false;
    }
    if ('x-forwarded-for' in headers) {
      const forwarded = headers['x-forwarded-for'];
      if (details.cern_roles.includes(this.serviceAccountRole) && forwarded.includes(this.ipAddressWhitelist)) {
        this.logger.infoMessage(`Authorized service account ${details.cern_upn} from IP address: ${forwarded}`);
        return true;
      }
    }
    throw new Error('Unauthorized service account');
  }

  /**
   * OpenID Connect callback - when successfully authorized (/callback)
   * Redirects to the application deserializes the query parameters from state variable and injects them to the url
   * @param {Request} req - HTTP request
   * @param {Response} res - HTTP response
   */
  identCallback(req, res) {
    this.openid.callback(req).then((tokenSet) => {
      const details = tokenSet.claims();
      // Allow some service accounts to access
      if (this.isAuthorizedServiceAccount(details, req.headers)) {
        details.cern_person_id = 0;
      }

      const { cern_person_id, cern_upn, name } = details;
      const access = this.authorise(details);
      // Set token and user details in the query
      const query = {
        personid: cern_person_id,
        name,
        username: cern_upn,
        access,
        token: this.o2TokenService.generateToken(cern_person_id, cern_upn, name, access),
      };

      // Read back user params from state
      const userQuery = JSON.parse(Buffer.from(req.query.state, 'base64').toString('ascii'));

      // Session parameters set by the server take precedence over the user's
      res.redirect(buildUrl('/', { ...userQuery, ...query }));
    }).catch((reason) => {
      this.logger.errorMessage(`OpenId failed: ${reason}`);
      res.status(401).send('OpenId failed');
    });
  }

  /**
   * Provides access roles for JWT token depending on users' role
   * @param {object} details - user details
   * @return {string} - comma separated access roles
   */
  authorise(details) {
    const scope = details?.cern_roles ? details.cern_roles : [];
    return scope.join(',');
  }

  /**
   * HTTPs server getter.
   * @return {object} - HTTPs server
   */
  get getServer() {
    return this.server;
  }

  /**
   * Logs a errors with throttling by IP address every 5 minutes with the first error logged immediately
   * and rest of occurrences after 5 minutes with number of occurrences.
   * @param {string} ip - IP address of the request
   * @param {string} name - Error name
   * @param {string} message - Error message
   * @private
   */
  _logErrorWithThrottling(ip, name, message) {
    const now = Date.now();
    const compositeKey = `${ip}/${name}/${message}`;

    if (!this._jwtErrorsByIp.has(compositeKey)) {
      this.logger.errorMessage(`${name} : ${message} (IP: ${ip})`);
      this._jwtErrorsByIp.set(compositeKey, {
        count: 1,
        lastLoggedTimestamp: now,
      });
    } else {
      const fiveMinutes = 5 * 60 * 1000;
      const lastErrorData = this._jwtErrorsByIp.get(compositeKey);
      const timeSinceLastLog = now - lastErrorData.lastLoggedTimestamp;

      if (timeSinceLastLog >= fiveMinutes) {
        if (lastErrorData.count > 1) {
          this.logger.errorMessage(`${name} : ${message} (IP: ${ip}) (occurrences: ${lastErrorData.count})`);
        } else {
          this.logger.errorMessage(`${name} : ${message} (IP: ${ip})`);
        }
        lastErrorData.count = 1;
        lastErrorData.lastLoggedTimestamp = now;
      } else {
        lastErrorData.count++;
      }
    }
  }

  /**
   * Verifies JWT token synchronously.
   * @todo use promises or generators to call it asynchronously!
   * @param {object} req - HTTP request
   * @param {object} res - HTTP response
   * @param {void} next - passes control to next matching route
   */
  jwtVerify(req, res, next) {
    try {
      this.jwtAuthenticate(req);
    } catch ({ name, message }) {
      this._logErrorWithThrottling(req.ip, name, message);

      res.status(403).json({
        error: '403 - Json Web Token Error',
        message,
      });
      return;
    }

    next();
  }

  /**
   * Parse the jwt from request and fill request's session and decoded fields accordingly
   *
   * @param {Request} req - Express Request object
   * @return {void} resolves once the request is filled with authentication, and reject if jwt verification failed
   * @throws {UnauthorizedAccessError} if token is invalid, expired or secret is wrong
   */
  jwtAuthenticate(req) {
    const data = this.o2TokenService.verify(req.query.token);

    req.decoded = data.decoded;
    req.session = {
      personid: parseInt(data.id, 10),
      username: data.username,
      name: data.name,
      access: data.access,
    };
  }

  /**
   * Given a Request object, returns a new one
   * with the query parameter, token, removed
   * @param {Request} req - Express Request object
   * @return {string} the original URL without the token
   */
  _parseOriginalUrl(req) {
    try {
      return req.originalUrl.replace(`token=${req.query.token}`, '');
    } catch {
      return req.originalUrl;
    }
  }
}

module.exports = HttpServer;
