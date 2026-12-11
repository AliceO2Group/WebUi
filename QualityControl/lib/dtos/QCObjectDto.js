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

import { getDateAsTimestamp } from './../../common/library/utils/dateTimeFormat.js';
import { CCDB_RESPONSE_BODY_KEYS, CCDB_RESPONSE_HEADER_KEYS as HEAD } from './../services/ccdb/CcdbConstants.js';
import { isPaletteOption } from './../../common/library/qcObject/utils.js';

const { VALID_FROM, PATH, CREATED } = CCDB_RESPONSE_BODY_KEYS;
// JSROOT: 1-9 grey, 10-50 default, 51-113 named palettes; 0 and > 113 fall back to its default
const MIN_PALETTE_ID = 1;
const MAX_PALETTE_ID = 113;

/**
 * QC Object data type object Class
 */
export default class QCObjectDto {
  /**
   * Constructor to initialize QCObject fields with default values
   */
  constructor() {
    this.id = '';
    this.name = '';
    this.path = '';
    this.created = '';
    this.lastModified = '';
    this.timestamp = '';

    this.size = '';

    this.drawingOptions = undefined;
    this.displayHints = undefined;

    this.root = {};
  }

  /**
   * Only accepts a trimmed integer within the palette ids supported by JSROOT
   * @param {string} raw - raw `qcg_palette` value
   * @returns {number | undefined} - returns palette integer or undefined if missing or invalid
   */
  static parsePalette(raw) {
    if (typeof raw !== 'string') {
      return undefined;
    }
    const trimmed = raw.trim();
    if (!/^\d+$/.test(trimmed)) {
      return undefined;
    }
    const palette = Number(trimmed);
    return palette >= MIN_PALETTE_ID && palette <= MAX_PALETTE_ID ? palette : undefined;
  }

  /**
   * Builds draw options and display hints with a valid `qcg_palette` replacing any palette already present in them
   * @param {string | undefined} rawDrawOptions - options from `drawoptions` metadata
   * @param {string | undefined} rawDisplayHints - options from `displayhints` metadata
   * @param {string | undefined} rawPalette - palette id from `qcg_palette` metadata
   * @returns {{drawOptions: string[], displayHints: string[]}} - options with correct palette logic
   */
  static buildDrawingOptions(rawDrawOptions, rawDisplayHints, rawPalette) {
    const drawOptions = rawDrawOptions?.split(' ') ?? [];
    const displayHints = rawDisplayHints?.split(' ') ?? [];
    const palette = QCObjectDto.parsePalette(rawPalette);
    if (palette === undefined) {
      return { drawOptions, displayHints };
    }
    return {
      drawOptions: [...drawOptions.filter((option) => !isPaletteOption(option)), `pal${palette}`],
      displayHints: displayHints.filter((option) => !isPaletteOption(option)),
    };
  }

  /**
   * Checks if passed object's path is valid:
   * * contains 'path' attribute
   * * path is composed of multiple blocks separated by '/'
   * @param {JSON} object - qc object representation
   * @returns {boolean} - whether the path is valid or not
   */
  static isObjectPathValid(object) {
    if (!object || !object['path']) {
      return false;
    } else if (object['path'].indexOf('/') === -1) {
      return false;
    }
    return true;
  }

  /**
   * Transforms an object from CCDB structure to a QCG normalized one;
   * * known keys are mapped to camelCase format
   * * timestamps (ms) are converted from string to number
   * @param {object} item - from CCDB
   * @returns {object} - JSON with keys in camelCase format
   */
  static toStandardObject(item) {
    if (item.etag) {
      try {
        item.etag = JSON.parse(item.etag);
      } catch {
        // nothing to do
      }
    }
    const { drawOptions, displayHints } =
      QCObjectDto.buildDrawingOptions(item?.drawoptions, item?.displayhints, item?.qcg_palette);
    const object = {
      id: item.etag,
      path: item.path,
      name: item.path,
      validFrom: getDateAsTimestamp(item[HEAD.VALID_FROM]),
      validUntil: getDateAsTimestamp(item[HEAD.VALID_UNTIL]),
      createdAt: getDateAsTimestamp(item[HEAD.CREATED_AT]),
      lastModified: getDateAsTimestamp(item[HEAD.LAST_MODIFIED]),
      fileName: item?.fileName,
      size: item?.size,
      drawOptions,
      displayHints,
      etag: item?.etag,
      runNumber: item?.runnumber,
      runType: item?.runtype ?? item?.run_type,
      partName: item?.partname,
      passName: item?.passname,
      periodName: item?.periodname,
      qcCheckName: item?.qc_check_name,
      qcQuality: item?.qc_quality,
      qcDetectorName: item?.qc_detector_name,
      qcTaskName: item?.qc_task_name,
      qcVersion: item?.qc_version,
      objectType: item?.objecttype,
      location: item?.location,
    };
    return object;
  }

  /**
   * Given a CCDB object response from GET request, parse the fields and return the new object as of type QcObjectLeaf
   * @param {object} item - CCDB object from GET request
   * @returns {QcObjectLeaf} - parsed object
   */
  static toQcObjectLeaf(item) {
    const objectLeaf = {
      name: item[PATH],
    };

    if (item[VALID_FROM] !== undefined) {
      objectLeaf.validFrom = getDateAsTimestamp(item[VALID_FROM]);
    }

    if (item[CREATED] !== undefined) {
      objectLeaf.createdAt = getDateAsTimestamp(item[CREATED]);
      objectLeaf.path = item[PATH];
    }

    return objectLeaf;
  }
}
