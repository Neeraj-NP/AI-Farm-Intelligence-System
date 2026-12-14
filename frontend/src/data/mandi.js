// Keys match backend/mandi_data.py COMMODITIES; grouped for the picker
export const GROUPS = [
  { key: 'cereals', items: ['wheat', 'paddy', 'rice', 'maize', 'bajra', 'jowar'] },
  { key: 'pulses', items: ['gram', 'arhar', 'moong', 'urad', 'masoor'] },
  { key: 'oilseeds', items: ['mustard', 'soyabean', 'groundnut', 'cotton'] },
  { key: 'vegetables', items: ['potato', 'onion', 'tomato', 'cauliflower', 'cabbage', 'brinjal', 'bhindi', 'green_chilli', 'peas', 'garlic', 'ginger'] },
  { key: 'fruits', items: ['banana', 'apple', 'mango', 'coconut'] },
];

// State names exactly as the AGMARKNET feed spells them (backend/mandi_data.py STATES)
export const STATES = [
  'Andhra Pradesh', 'Assam', 'Bihar', 'Chandigarh', 'Chattisgarh', 'Goa', 'Gujarat',
  'Haryana', 'Himachal Pradesh', 'Jammu and Kashmir', 'Jharkhand', 'Karnataka', 'Kerala',
  'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya', 'Nagaland', 'NCT of Delhi',
  'Odisha', 'Pondicherry', 'Punjab', 'Rajasthan', 'Tamil Nadu', 'Telangana', 'Tripura',
  'Uttar Pradesh', 'Uttarakhand', 'West Bengal',
];
