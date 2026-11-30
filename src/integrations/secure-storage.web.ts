// SecureStore has no web implementation. Expo web is only used for layout checks, so
// credentials live in memory there and are never written to browser storage.
const memory = new Map<string, string>();

export const getItemAsync = async (key: string) => memory.get(key) ?? null;

export const setItemAsync = async (key: string, value: string) => {
  memory.set(key, value);
};

export const deleteItemAsync = async (key: string) => {
  memory.delete(key);
};
