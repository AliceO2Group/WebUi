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
  const { drawOptions, displayHints } = QCObjectDto.toStandardObject({ path: 'qc/TST/MO/obj', ...metadata });
  return { drawOptions, displayHints };
};

/**
 * Test suite for QCObjectDTO
 * @returns {undefined}
 */
export const qcObjectDtoSuite = () => {
  suite('QCObjectDTO - Test suite', () => {
    const testCases = [
      {
        title: 'add palette from qcg_palette',
        metadata: { qcg_palette: '55' },
        expected: ['pal55'],
      },
      {
        title: 'add palette from qcg_palette after other drawoptions',
        metadata: { drawoptions: 'colz', qcg_palette: '55' },
        expected: ['colz', 'pal55'],
      },
      {
        title: 'keep legacy palette from drawoptions when qcg_palette is missing',
        metadata: { drawoptions: 'colz pal75' },
        expected: ['colz', 'pal75'],
      },
      {
        title: 'let qcg_palette prevail over palette in drawoptions',
        metadata: { drawoptions: 'colz pal75', qcg_palette: '55' },
        expected: ['colz', 'pal55'],
      },
      {
        title: 'ignore invalid qcg_palette',
        metadata: { drawoptions: 'colz', qcg_palette: 'abc' },
        expected: ['colz'],
      },
      {
        title: 'ignore empty qcg_palette',
        metadata: { qcg_palette: '' },
        expected: [],
      },
      {
        title: 'trim whitespace around qcg_palette',
        metadata: { qcg_palette: ' 55 ' },
        expected: ['pal55'],
      },
      {
        title: 'ignore qcg_palette mixing digits and letters',
        metadata: { drawoptions: 'colz pal75', qcg_palette: '55abc' },
        expected: ['colz', 'pal75'],
      },
      {
        title: 'ignore qcg_palette above the supported range and keep legacy palette',
        metadata: { drawoptions: 'colz pal75', qcg_palette: '114' },
        expected: ['colz', 'pal75'],
      },
      {
        title: 'accept qcg_palette at the upper bound of the supported range',
        metadata: { qcg_palette: '113' },
        expected: ['pal113'],
      },
    ];

    testCases.forEach(({ title, metadata, expected }) => {
      test(`should ${title}`, () => {
        deepStrictEqual(optionsOf(metadata).drawOptions, expected);
      });
    });

    test('should remove palette from displayhints when qcg_palette is valid', () => {
      deepStrictEqual(
        optionsOf({ displayhints: 'logz pal75', qcg_palette: '55' }),
        { drawOptions: ['pal55'], displayHints: ['logz'] },
      );
    });

    test('should keep palette in displayhints when qcg_palette is missing', () => {
      deepStrictEqual(
        optionsOf({ displayhints: 'logz pal75' }),
        { drawOptions: [], displayHints: ['logz', 'pal75'] },
      );
    });
  });
};
