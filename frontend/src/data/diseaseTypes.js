// What causes each problem the disease model can report. Used to pick the general
// advice (disease.typeAdvice.<type>) when there is no crop-specific advice.
const TYPES = {
  fungal: [
    'alternaria leaf spot', 'anthracnose', 'berry blotch', 'black leaf spot', 'black leaf streak', 'black rot', 'blast',
    'brown spot', 'cercospora leaf spot', 'cigar end rot', 'common root rot', 'common rust', 'cordana', 'downy mildew',
    'early blight', 'early leaf spot', 'frog eye leaf spot', 'fusarium wilt', 'gray leaf spot', 'head scab', 'late blight',
    'late leaf spot', 'leaf blight', 'leaf mold', 'leaf rust', 'leaf spot', 'neck blast', 'northern leaf blight', 'panama',
    'pestalotiopsis', 'phomopsis fruit rot', 'powdery mildew', 'red rot', 'rust', 'scab', 'septoria', 'septoria leaf spot',
    'sheath blight', 'sigatoka', 'smut', 'stem rust', 'tan spot', 'target spot', 'yb sigatoka', 'yellow rust',
  ],
  bacterial: [
    'angular leaf spot', 'bacterial blight', 'bacterial leaf streak', 'bacterial panicle blight', 'bacterial spot',
    'bacterial spot rot', 'bacterial wilt', 'black chaff', 'canker', 'halo blight', 'moko',
  ],
  // viruses and the citrus greening bacterium: spread by insects, no cure for the plant
  vector: [
    'bract mosaic virus', 'bunchy top', 'greening disease', 'leaf crinkle', 'leaf curl', 'leaf curl virus',
    'leafroll disease', 'mosaic', 'mosaic virus', 'tungro', 'yellow leaf', 'yellow leaf curl virus', 'yellow mosaic',
  ],
  pest: [
    'aphid', 'dead heart', 'flea beetle', 'hispa', 'insect pest', 'jassids', 'mite', 'spider mites', 'stem fly', 'whitefly',
  ],
  nutrient: [
    'blossom end rot', 'herbicide growth damage', 'leaf reddening', 'leaf variegation', 'nutrition deficiency', 'yellowing',
  ],
};

const BY_NAME = Object.fromEntries(Object.entries(TYPES).flatMap(([type, names]) => names.map(n => [n, type])));

/** 'fungal' | 'bacterial' | 'vector' | 'pest' | 'nutrient' | 'healthy' (unknown names count as fungal) */
export const diseaseType = name => (name === 'healthy' ? 'healthy' : BY_NAME[name] || 'fungal');

export default TYPES;
