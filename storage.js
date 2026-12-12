// Browser persistence for Free Ear.
const storage = (() => {
    const prefix = "freeEar.";

    return {
        save(key, data) {
            try {
                const json = JSON.stringify(data);

                if (json === undefined) {
                    return false;
                }

                localStorage.setItem(prefix + key, json);
                return true;
            } catch (error) {
                console.warn("Unable to save Free Ear data:", key, error);
                return false;
            }
        },

        load(key, fallback = null) {
            try {
                const json = localStorage.getItem(prefix + key);
                return json === null ? fallback : JSON.parse(json);
            } catch (error) {
                console.warn("Unable to load Free Ear data:", key, error);
                return fallback;
            }
        },

        remove(key) {
            try {
                localStorage.removeItem(prefix + key);
                return true;
            } catch (error) {
                console.warn("Unable to remove Free Ear data:", key, error);
                return false;
            }
        },

        exists(key) {
            try {
                return localStorage.getItem(prefix + key) !== null;
            } catch (error) {
                console.warn("Unable to check Free Ear data:", key, error);
                return false;
            }
        }
    };
})();