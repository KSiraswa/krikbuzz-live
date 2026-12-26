const prisma = require("./db");
const { createApp } = require("./app");
const app = createApp({ prisma, secret: process.env.JWT_SECRET });
const PORT = process.env.PORT || 5000;

app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
});
