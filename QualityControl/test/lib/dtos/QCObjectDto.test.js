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

import { suite, test } from 'node:test';
import { deepStrictEqual } from 'node:assert';
import QCObjectDto from '../../../lib/dtos/QCObjectDto.js';

const optionsOf = (metadata) => {
  const { drawOptions, displayHints, palette } = QCObjectDto.toStandardObject({ path: 'qc/TST/MO/obj', ...metadata });
  return { drawOptions, displayHints, palette };
};

/**
 * Test suite for QCObjectDTO
 * @returns {undefined}
 */
export const qcObjectDtoSuite = () => {
  suite('QCObjectDTO - Test suite', () => {
    const paletteCases = [
      { title: 'parse a valid qcg_palette', raw: '55', expected: 55 },
      { title: 'trim whitespace around qcg_palette', raw: ' 55 ', expected: 55 },
      { title: 'accept the lower bound of the supported range', raw: '1', expected: 1 },
      { title: 'accept the upper bound of the supported range', raw: '113', expected: 113 },
      { title: 'ignore a missing qcg_palette', raw: undefined, expected: undefined },
      { title: 'ignore an empty qcg_palette', raw: '', expected: undefined },
      { title: 'ignore a non-numeric qcg_palette', raw: 'abc', expected: undefined },
      { title: 'ignore a qcg_palette mixing digits and letters', raw: '55abc', expected: undefined },
      { title: 'ignore a qcg_palette of 0', raw: '0', expected: undefined },
      { title: 'ignore a qcg_palette above the supported range', raw: '114', expected: undefined },
    ];

    paletteCases.forEach(({ title, raw, expected }) => {
      test(`should ${title}`, () => {
        deepStrictEqual(optionsOf({ qcg_palette: raw }).palette, expected);
      });
    });
  });
};
