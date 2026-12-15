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

/**
 * Error thrown (as promise rejection) by the json helpers when a request does not succeed.
 * It is a regular `Error`, so it works with `instanceof`, stack traces, `try/catch` and error boundaries.
 */
export class JsonFetchError extends Error {
  /**
   * Create the error
   * @param {string} message - human readable description of the failure
   * @param {object} [details] - additional information
   * @param {number} [details.status] - HTTP status, 0 when no response was received
   * @param {object} [details.body] - parsed body sent by the server, if any
   * @param {Error} [details.cause] - original error, if any
   */
  constructor(message, { status = 0, body = null, cause } = {}) {
    super(message, cause ? { cause } : undefined);
    this.name = 'JsonFetchError';
    this.status = status;
    this.body = body;
  }
}
