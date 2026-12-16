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
import { ok, equal, deepStrictEqual } from 'node:assert';

import {
  isObjectOfTypeChecker,
  OBJECT_TYPE_KEY,
  generateDrawingOptionList,
  parseObjects,
  mergeDrawingOptionsByPriority,
} from './../../../../common/library/qcObject/utils.js';
import QCObjectDto from '../../../../lib/dtos/QCObjectDto.js';

/**
 * Test Suite for the common library of qcg - utils module
 * @returns {undefined}
 */
export const commonLibraryQcObjectUtilsTestSuite = () => {
  suite('isObjectOfTypeChecker - test suite', () => {
    test('should successfully return that object is checker when type matches', () => {
      const qcObject = {
        [OBJECT_TYPE_KEY]: 'some-qualityobject-to-render',
      };
      ok(isObjectOfTypeChecker(qcObject));
    });

    test('should successfully return that object is NOT a checker when type does not match', () => {
      const qcObject = {
        [OBJECT_TYPE_KEY]: 'TGraph',
      };
      equal(isObjectOfTypeChecker(qcObject), false);
    });

    test('should successfully return that object is NOT a checker when type is missing', () => {
      const qcObject = {
        [OBJECT_TYPE_KEY]: '',
      };
      equal(isObjectOfTypeChecker(qcObject), false);
      equal(isObjectOfTypeChecker({}), false);
    });
  });

  suite('generateDrawingOptionList - test suite', () => {
    test('should successfully remove duplicates from given list', () => {
      const drawingOptions = ['colz', 'colz', 'gridx'];
      deepStrictEqual(generateDrawingOptionList({}, drawingOptions), ['colz', 'gridx', 'nostat', 'f']);
    });

    test('should successfully add `f` option for non-graph types', () => {
      deepStrictEqual(generateDrawingOptionList({}, []), ['nostat', 'f']);
      deepStrictEqual(generateDrawingOptionList({ _typename: 'TFlex' }, []), ['nostat', 'f']);
    });

    test('should successfully NOT add `f` option for graph types', () => {
      deepStrictEqual(generateDrawingOptionList({ _typename: 'TGraph' }, ['colz']), ['colz', 'nostat']);
    });

    test('should successfully return single `nostat` if empty list is provided', () => {
      deepStrictEqual(generateDrawingOptionList({ _typename: 'TGraph' }, []), ['nostat']);
    });

    test('should successfully add `optstat=111` if `stat` is passed in options', () => {
      deepStrictEqual(
        generateDrawingOptionList({ _typename: 'TGraph' }, ['gridx', 'stat']),
        ['gridx', 'optstat=1111'],
      );
    });
  });

  suite('parseObjects - test suite', () => {
    test('should successfully parse objects', () => {
      const objectsToParse = [{ path: 'qc/CPV/M0/Physics/BadChannelMapM2' }];
      const expectedParsed = [{ name: 'qc/CPV/M0/Physics/BadChannelMapM2' }];
      deepStrictEqual(
        parseObjects(objectsToParse, QCObjectDto),
        expectedParsed,
      );
    });
    test('should skip object without path', () => {
      const objectsToParse = [{ notPath: 'something' }];
      const expectedParsed = [];

      deepStrictEqual(parseObjects(objectsToParse, QCObjectDto), expectedParsed);
    });

    test('should skip object with invalid path format', () => {
      const objectsToParse = [{ path: 'invalid_path' }];
      const expectedParsed = [];

      deepStrictEqual(parseObjects(objectsToParse, QCObjectDto), expectedParsed);
    });
  });

  suite('mergeDrawingOptionsByPriority - test suite', () => {
    const cases = [
      {
        title: 'merge layout options before object options',
        object: { drawOptions: ['colz'], displayHints: ['logz'] },
        layout: ['gridx'],
        expected: ['gridx', 'colz', 'logz'],
      },
      {
        title: 'remove duplicated options',
        object: { drawOptions: ['colz'], displayHints: ['logz'] },
        layout: ['logz'],
        expected: ['logz', 'colz'],
      },
      {
        title: 'apply qcg_palette when no other palette is set',
        object: { drawOptions: ['colz'], palette: 55 },
        layout: [],
        expected: ['colz', 'pal55'],
      },
      {
        title: 'let qcg_palette prevail over palettes in drawOptions and displayHints',
        object: { drawOptions: ['colz', 'pal75'], displayHints: ['pal87'], palette: 55 },
        layout: [],
        expected: ['colz', 'pal55'],
      },
      {
        title: 'let a layout palette prevail over qcg_palette',
        object: { drawOptions: ['colz'], palette: 55 },
        layout: ['PAL87'],
        expected: ['colz', 'PAL87'],
      },
      {
        title: 'keep only the first palette set in the layout',
        object: {},
        layout: ['pal87', 'pal51'],
        expected: ['pal87'],
      },
      {
        title: 'prefer a legacy palette in drawOptions over one in displayHints',
        object: { drawOptions: ['colz', 'pal75'], displayHints: ['logz', 'pal87'] },
        layout: [],
        expected: ['colz', 'logz', 'pal75'],
      },
      {
        title: 'let a layout palette prevail over a legacy palette when qcg_palette is not set',
        object: { drawOptions: ['colz', 'pal75'], displayHints: ['pal87'] },
        layout: ['pal55'],
        expected: ['colz', 'pal55'],
      },
      {
        title: 'remove options duplicated between drawOptions and displayHints',
        object: { drawOptions: ['colz', 'logz'], displayHints: ['logz'] },
        layout: [],
        expected: ['colz', 'logz'],
      },
      {
        title: 'return no options when there are none',
        object: undefined,
        layout: undefined,
        expected: [],
      },
    ];

    cases.forEach(({ title, object, layout, expected }) => {
      test(`should ${title}`, () => {
        deepStrictEqual(mergeDrawingOptionsByPriority(object, layout), expected);
      });
    });

    test('should use only layout options, including its palette, when ignoreDefaults is set', () => {
      deepStrictEqual(
        mergeDrawingOptionsByPriority({ drawOptions: ['colz', 'pal75'], palette: 55 }, ['logz', 'pal87'], true),
        ['logz', 'pal87'],
      );
    });

    test('should drop qcg_palette when ignoreDefaults is set and the layout has no palette', () => {
      deepStrictEqual(mergeDrawingOptionsByPriority({ drawOptions: ['colz'], palette: 55 }, ['logz'], true), ['logz']);
    });

    test('should drop palettes in drawOptions and displayHints when ignoreDefaults is set', () => {
      deepStrictEqual(
        mergeDrawingOptionsByPriority({ drawOptions: ['colz', 'pal75'], displayHints: ['pal87'] }, ['logz'], true),
        ['logz'],
      );
    });
  });
};
