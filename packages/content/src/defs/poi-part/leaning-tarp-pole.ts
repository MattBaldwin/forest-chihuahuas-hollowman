import PoiPartType from '../../types/poi-part';

/** The last pole of a shelter leans towards the short one; the torn tarp still hangs from the line between them. */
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
      shape: 'CYLINDER',
      size: [0.012, 1.43, 0.012],
      at: [1.225, 1.695, -0.01],
      color: '#a89c80',
      rotation: [0.02, 0, 1.066],
    },
    {
      shape: 'CYLINDER',
      size: [0.012, 1.527, 0.012],
      at: [2.225, 0.685, 0.01],
      color: '#a89c80',
      rotation: [0.02, 0, 0.513],
    },
    {
      shape: 'CYLINDER',
      size: [0.06, 1.42, 0.06],
      at: [1.9, 0.68, 0],
      color: '#5f5141',
      rotation: [0.02, 0, 0.074],
    },
    {
      shape: 'DRAPE',
      size: [1.5, 1.9, 0.42],
      at: [1.24, 1.1, 0.0],
      color: '#77745a',
      colorTop: '#a7a283',
      ties: [
        [-0.62, 0.92, 0],
        [0.05, 0.55, 0],
        [0.56, 0.27, 0.02],
      ],
    },
    {
      shape: 'CRUMPLE',
      size: [1.15, 0.2, 0.8],
      at: [1.05, 0.08, 0.2],
      color: '#77745a',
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
