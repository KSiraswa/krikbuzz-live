const prisma = require("./db");
const { createServer } = require("./app");
const server = createServer({ prisma, secret: process.env.JWT_SECRET });
const PORT = process.env.PORT || 5000;

server.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
});
