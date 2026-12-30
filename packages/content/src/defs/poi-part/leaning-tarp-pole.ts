import PoiPartType from '../../types/poi-part';

/** The last pole of a shelter still leans on its line; the tarp hangs off it by one corner. */
export default PoiPartType.define({
  id: 'poi-part.leaning-tarp-pole',
  name: 'Leaning Tarp Pole',
  groups: ['dropped-camp'],
  slot: 'SHELTER',
  placement: 'CENTRE',
  blocker: { radius: 0.15, height: 2.1 },
  placeholder: [
    {
      shape: 'CYLINDER',
      size: [0.075, 2.322, 0.075],
      at: [0.25, 1.02, -0.025],
      color: '#6b5d4c',
      rotation: [-0.023, 0, -0.324],
    },
    {
      shape: 'CYLINDER',
      size: [0.014, 2.767, 0.014],
      at: [-0.39, 1.015, 0.1],
      color: '#a89c80',
      rotation: [2.99, 0, 0.767],
    },
    {
      shape: 'CLOTH',
      size: [1.25, 1.5, 0.22],
      at: [0.86, 1.28, 0.02],
      color: '#8f8b6d',
      colorTop: '#a7a283',
      rotation: [0, 0.12, -0.16],
    },
    {
      shape: 'CLOTH',
      size: [0.5, 0.95, 0.14],
      at: [0.2, 1.3, 0.06],
      color: '#7d7a60',
      colorTop: '#98947a',
      rotation: [0, -0.35, 0.22],
    },
    {
      shape: 'CRUMPLE',
      size: [1.3, 0.22, 0.9],
      at: [1.15, 0.09, 0.15],
      color: '#7d7a60',
      rotation: [0, 0.5, 0],
    },
    {
      shape: 'CYLINDER',
      size: [0.07, 1.956, 0.07],
      at: [0.075, 0.07, -0.775],
      color: '#57493b',
      rotation: [1.31, 0, -1.491],
    },
    {
      shape: 'CYLINDER',
      size: [0.03, 0.26, 0.03],
      at: [-1.34, 0.075, 0.24],
      color: '#57493b',
      rotation: [-0.159, 0, -0.233],
    },
  ],
  hooks: [{ tag: 'tarp-stirs', at: [0.8, 1.2, 0.2] }],
});
