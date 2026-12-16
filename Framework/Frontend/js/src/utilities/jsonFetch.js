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

import fetchClient from '../fetchClient.js';
import { JsonFetchError } from '../errors/JsonFetchError.js';

/**
 * Send a request to an endpoint, and extract the JSON response.
 *
 * The endpoint is expected to follow some conventions:
 * - a valid request without data to return replies with a 204
 * - an error is a non-2XX status, optionally with a JSON body containing a `message` field
 * - a valid request with data replies with JSON
 *
 * Any option accepted by the native `fetch` can be used (headers, signal, ...). An object `body` is JSON stringified.
 * Headers are merged on top of `Accept: application/json` (and `Content-Type` when a body is sent).
 * @param {string} endpoint - the remote endpoint to send request to
 * @param {RequestInit} [options] - the request options, see {@link fetch} native function
 * @return {Promise<object|null>} resolves with the parsed body (null on 204)
 * @throws {JsonFetchError} (rejection) with `status`, `body` and `message`
 * @example
 * import {jsonFetch} from '/js/src/index.js';
 * const items = await jsonFetch('/api/items', {method: 'GET'});
 */
export const jsonFetch = async (endpoint, options = {}) => {
  const { body, headers, ...rest } = options;
  const requestHeaders = { Accept: 'application/json', ...headers };
  const requestOptions = { ...rest, headers: requestHeaders };

  if (body !== undefined && body !== null) {
    const isPlainObject = typeof body === 'object' && !(body instanceof FormData)
      && !(body instanceof Blob) && !(body instanceof URLSearchParams) && !(body instanceof ArrayBuffer);
    requestOptions.body = isPlainObject ? JSON.stringify(body) : body;
    if (isPlainObject && !Object.keys(requestHeaders).some((key) => key.toLowerCase() === 'content-type')) {
      requestHeaders['Content-Type'] = 'application/json';
    }
  }

  let response;
  try {
    response = await fetchClient(endpoint, requestOptions);
  } catch (cause) {
    if (cause?.name === 'AbortError') {
      throw cause;
    }
    throw new JsonFetchError('Connection to server failed, please try again', { cause });
  }

  let result = null;
  if (response.status !== 204) {
    try {
      result = await response.json();
    } catch (cause) {
      if (response.ok) {
        throw new JsonFetchError('Parsing result from server failed', { status: response.status, cause });
      }
    }
  }

  if (!response.ok) {
    const serverMessage = typeof result?.message === 'string' ? result.message : null;
    throw new JsonFetchError(
      serverMessage || `Request failed with status ${response.status}`,
      { status: response.status, body: result },
    );
  }

  return result;
};

/**
 * Build a function sending a request with a given HTTP method
 * @param {string} method - HTTP method
 * @param {boolean} [withBody] - false if the method does not accept a body
 * @return {function(string, RequestInit=): Promise<object|null>} request function
 */
const withMethod = (method, withBody = true) => (endpoint, options = {}) => {
  const { body, ...rest } = options;
  return jsonFetch(endpoint, withBody ? { ...rest, body, method } : { ...rest, method });
};

/**
 * Send a GET request, any `body` in the options is ignored
 * @example const items = await jsonGet('/api/items', {signal});
 */
export const jsonGet = withMethod('GET', false);

/**
 * Send a POST request, an object `body` is sent as JSON
 * @example const created = await jsonPost('/api/items', {body: {name: 'a'}});
 */
export const jsonPost = withMethod('POST');

/**
 * Send a PUT request, an object `body` is sent as JSON
 * @example await jsonPut('/api/items/1', {body: {name: 'b'}});
 */
export const jsonPut = withMethod('PUT');

/**
 * Send a PATCH request, an object `body` is sent as JSON
 * @example await jsonPatch('/api/items/1', {body: {name: 'c'}});
 */
export const jsonPatch = withMethod('PATCH');

/**
 * Send a DELETE request, an object `body` is sent as JSON
 * @example await jsonDelete('/api/items/1');
 */
export const jsonDelete = withMethod('DELETE');
