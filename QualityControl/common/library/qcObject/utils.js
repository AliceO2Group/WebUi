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

export const QC_CHECKER_TYPE = 'qualityobject';
export const OBJECT_TYPE_KEY = '_typename';

const PALETTE_OPTION_REGEX = /^pal\d+$/i;

/**
 * Whether a drawing option selects a colour palette (e.g. `pal55`, `PAL75`)
 * @param {string} option - single drawing option
 * @returns {boolean} - true if the option is a palette option
 */
export const isPaletteOption = (option) => PALETTE_OPTION_REGEX.test(option);

/**
 * Merges the layout's options with the object's own options and keeps exactly one palette.
 * JSROOT applies the first `PAL` option it finds, so the palette is resolved here instead of relying on merge order.
 * Palette precedence: layout options, then `palette` (`qcg_palette` metadata), then a palette in `drawOptions`,
 * then one in `displayHints`. With `ignoreDefaults`, only the layout's options are used.
 * @param {object} objectOptions - options coming from the object metadata
 * @param {string[]} [objectOptions.drawOptions] - from `drawoptions` metadata
 * @param {string[]} [objectOptions.displayHints] - from `displayhints` metadata
 * @param {number} [objectOptions.palette] - from `qcg_palette` metadata
 * @param {string[]} layoutDisplayOptions - options configured for the object in the layout
 * @param {boolean} ignoreDefaults - whether the object's own options should be ignored
 * @returns {string[]} - unique drawing options, with the selected palette (if any) last
 */
export function mergeDrawingOptionsByPriority(
  { drawOptions = [], displayHints = [], palette } = {},
  layoutDisplayOptions = [],
  ignoreDefaults = false,
) {
  const objectOptions = ignoreDefaults ? [] : [...drawOptions, ...displayHints];
  const objectPalette = objectOptions.find(isPaletteOption);

  const layoutPalette = layoutDisplayOptions.find(isPaletteOption);
  const qcgPalette = ignoreDefaults || palette === undefined ? undefined : `pal${palette}`;

  let selectedPalette = undefined;
  if (layoutPalette) {
    selectedPalette = layoutPalette;
  } else if (qcgPalette) {
    selectedPalette = qcgPalette;
  } else if (objectPalette) {
    selectedPalette = objectPalette;
  }

  const options = [...layoutDisplayOptions, ...objectOptions].filter((option) => !isPaletteOption(option));

  const uniqueOptions = [...new Set(options)];

  return selectedPalette ? [...uniqueOptions, selectedPalette] : uniqueOptions;
}

/**
 * Given a QCObject representation, return if the type of the object is checker
 * @param {object} object - qc object representation as JSON
 * @returns {boolean} - true/false depending on type of object
 */
export function isObjectOfTypeChecker(object) {
  const objectType = object['_typename'] ?? '';
  return objectType.toLowerCase().includes(QC_CHECKER_TYPE);
}

/**
 * Method to generate drawing option list based on provided options and object type
 * @param {RootObject} rootObject - QC object to be plotted
 * @param {Array<string>} options - list of drawing options and display hints
 * @returns {string[]} - drawing options
 */
export function generateDrawingOptionList(rootObject, options) {
  options = Array.from(new Set(options));

  const index = options.indexOf('stat');
  if (index >= 0) {
    /*
     * Usage of statbox is done via the: 'optstat' and 'nostat'
     * https://github.com/root-project/jsroot/blob/master/docs/JSROOT.md#drawing-objects-in-jsroot
     */
    options[index] = 'optstat=1111';
  } else {
    options.push('nostat');
  }

  if (rootObject?._typename !== 'TGraph') {
    /*
     * Use user's defined options and add undocumented option "f" allowing color changing on redraw
     * (color is fixed without it)
     */
    options.push('f');
  }
  return options;
}

/**
 * Method to generate drawing option list based on provided options and object type
 * @param {RootObject} root - root object in JSON representation
 * @param {string[]} drawingOptions - list of options to be used for drawing object
 * @returns {string} The drawing options seperated by ;
 */
export function generateDrawingOptionString(root, drawingOptions) {
  const drawingOptionList = generateDrawingOptionList(root, drawingOptions);
  return drawingOptionList.join(';');
}

/**
 * Given a list of objects form CCDB, parse, filter and keep only valid objects.
 * Use `for loop` to iterate only once rather than chained array operations as we expect lots of objects
 * @param {Array<object>} objects - objects to be filtered
 * @param dto
 * @returns {Array<QcObjectLeaf>} - list of objects parsed and filtered
 */
export function parseObjects(objects, dto) {
  const list = [];
  for (const object of objects) {
    if (dto.isObjectPathValid(object)) {
      list.push(dto.toQcObjectLeaf(object));
    }
  }
  return list;
}
