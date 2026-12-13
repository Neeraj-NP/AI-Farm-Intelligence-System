// Display names for Indian states/UTs. Data sources spell some names differently
// (AGMARKNET: "Chattisgarh", "NCT of Delhi"; APY: "Jammu And Kashmir"), so map
// those to one English form, then to Hindi.
const ALIASES = {
  Chattisgarh: 'Chhattisgarh',
  'NCT of Delhi': 'Delhi',
  Pondicherry: 'Puducherry',
  'Jammu And Kashmir': 'Jammu and Kashmir',
  'Andaman And Nicobar Islands': 'Andaman and Nicobar Islands',
  'The Dadra And Nagar Haveli And Daman And Diu': 'Dadra and Nagar Haveli and Daman and Diu',
};

const HI = {
  'Andaman and Nicobar Islands': 'अंडमान और निकोबार द्वीपसमूह', 'Andhra Pradesh': 'आंध्र प्रदेश',
  'Arunachal Pradesh': 'अरुणाचल प्रदेश', Assam: 'असम', Bihar: 'बिहार', Chandigarh: 'चंडीगढ़',
  Chhattisgarh: 'छत्तीसगढ़', 'Dadra and Nagar Haveli and Daman and Diu': 'दादरा और नगर हवेली और दमन और दीव',
  Delhi: 'दिल्ली', Goa: 'गोवा', Gujarat: 'गुजरात', Haryana: 'हरियाणा', 'Himachal Pradesh': 'हिमाचल प्रदेश',
  'Jammu and Kashmir': 'जम्मू और कश्मीर', Jharkhand: 'झारखंड', Karnataka: 'कर्नाटक', Kerala: 'केरल',
  Ladakh: 'लद्दाख', 'Madhya Pradesh': 'मध्य प्रदेश', Maharashtra: 'महाराष्ट्र', Manipur: 'मणिपुर',
  Meghalaya: 'मेघालय', Mizoram: 'मिज़ोरम', Nagaland: 'नागालैंड', Odisha: 'ओडिशा', Puducherry: 'पुडुचेरी',
  Punjab: 'पंजाब', Rajasthan: 'राजस्थान', Sikkim: 'सिक्किम', 'Tamil Nadu': 'तमिलनाडु', Telangana: 'तेलंगाना',
  Tripura: 'त्रिपुरा', 'Uttar Pradesh': 'उत्तर प्रदेश', Uttarakhand: 'उत्तराखंड', 'West Bengal': 'पश्चिम बंगाल',
};

export function stateLabel(name, lang) {
  const en = ALIASES[name] || name;
  return lang === 'hi' ? HI[en] || en : en;
}
