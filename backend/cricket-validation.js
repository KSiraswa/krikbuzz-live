const isUUID = require("validator/lib/isUUID");

class RequestError extends Error {
    constructor(status, message) {
        super(message);
        this.status = status;
    }
}

function requireValue(valid, message) {
    if (!valid) throw new RequestError(400, message);
}

function id(value) {
    requireValue(typeof value === "string" && isUUID(value), "Invalid ID.");
    return value.toLowerCase();
}

module.exports = { RequestError, requireValue, id };
