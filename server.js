require("dotenv").config();
const express = require("express");
const mongoose = require("mongoose");
const cors = require("cors");
const { randomUUID } = require("crypto");

const app = express();
app.use(express.json());
app.use(cors({ origin: process.env.FRONT_ORIGIN || "http://localhost:4200" }));

// Conexión a Mongo
const mongoUri = process.env.MONGO_URI;
const dbName = process.env.DB_NAME;
const collectionProducts = process.env.COLLECTION_PRODUCTS;
const collectionOrders = process.env.COLLECTION_ORDERS;
const collectionTables = process.env.COLLECTION_TABLES;
const collectionCashRegister = process.env.COLLECTION_CASH_REGISTER;

mongoose
  .connect(mongoUri, { dbName })
  .then(() => {
    console.log("✅ Conectado a MongoDB");
  })
  .catch((err) => {
    console.error("❌ Error al conectar a MongoDB:", err);
  });

// Modelos para las colecciones
const ProductSchema = new mongoose.Schema({
  name: { type: String },
  price: { type: Number },
  image: { type: String },
  category: { type: String },
});
const Product = mongoose.model("Product", ProductSchema, collectionProducts);

const OrderSchema = new mongoose.Schema({
  number: { type: Number },
  state: { type: String },
  oringTable: { type: String },
  sessionId: { type: String },
  contentOrder: [
    {
      productId: { type: String },
      name: { type: String },
      price: { type: Number },
      image: { type: String },
      category: { type: String },
      quantity: { type: Number, default: 1 },
    },
  ],
});
const Order = mongoose.model("Order", OrderSchema, collectionOrders);

const TableSchema = new mongoose.Schema({
  name: { type: String },
  isOcuppied: { type: Boolean },
  waitingOrder: { type: Boolean },
  currentSessionId: { type: String },
});
const Table = mongoose.model("Table", TableSchema, collectionTables);

const CashRegisterSchema = new mongoose.Schema({
  money: { type: Number },
});
const CashRegister = mongoose.model(
  "CashRegister",
  CashRegisterSchema,
  collectionCashRegister
);

// Endpoint mostrar que funciona
app.get("/", async (req, res) => {
  return res.json({ message: "API FUNCIONANDO 🦾" });
});

// ENDPOINT CONJUNTO PARA [DESKTOP/MOBILE]
// Endpoint para recuperar el estado de las mesas
app.get("/api/tables", async (req, res) => {
  try {
    // Obtener todas la mesas
    const tables = await Table.find();
    res.status(200).json(tables);
  } catch (error) {
    res
      .status(500)
      .json({ message: "Error en el servidor", error: error.message });
  }
});

// ENDPOINTS PARA DESKTOP
// Endpoint para obtener los pedidos que tenemos que atender
app.get("/api/orders/pendings", async (req, res) => {
  try {
    // Solo las ordenes pendientes para gestioniar
    const state = "Pending";
    // Obtener todas los pedidos pendientes
    const orders = await Order.find({ state: state });
    res.status(200).json(orders);
  } catch (error) {
    res
      .status(500)
      .json({ message: "Error en el servidor", error: error.message });
  }
});

// Endpoint para aceptar un pedido
app.post("/api/order/accept", async (req, res) => {
  try {
    // Recuperar el id del pedido
    const { id } = req.body;

    // Actualizar pedido para aceptarlo
    const order = await Order.findByIdAndUpdate(
      { _id: id },
      { state: "Accepted" }
    );

    // Si no encontro el pedido mandar el error
    if (!order)
      return res.status(404).json({ message: "Pedido no encontrado" });

    // Si no hay pedidos pendientes de esa sesion cambiamos el estado de waitingOrder
    const pendingCount = await Order.countDocuments({ sessionId: order.sessionId, state: "Pending" });
    await Table.updateOne(
      { currentSessionId: order.sessionId },
      { $set: { waitingOrder: pendingCount > 0 } }
    );

    // El pedido se acepto
    res.status(200).json({ message: "Pedido aceptado", order });
  } catch (error) {
    res
      .status(500)
      .json({ message: "Error en el servidor", error: error.message });
  }
});

// Endpoint para cancelar un pedido
app.post("/api/order/cancel", async (req, res) => {
  try {
    // Recuperar el id del pedido
    const { id } = req.body;

    // Actualizar pedido para cancelarlo
    const order = await Order.findByIdAndUpdate(
      { _id: id },
      { state: "Canceled" }
    );

    // Si no encontro el pedido mandar el error
    if (!order)
      return res.status(404).json({ message: "Pedido no encontrado" });

    // Si no hay pedidos pendientes de esa sesion cambiamos el estado de waitingOrder
    const pendingCount = await Order.countDocuments({ sessionId: order.sessionId, state: "Pending" });
    await Table.updateOne(
      { currentSessionId: order.sessionId },
      { $set: { waitingOrder: pendingCount > 0 } }
    );

    // El pedido se cancelo
    res.status(200).json({ message: "Pedido cancelado", order });
  } catch (error) {
    res
      .status(500)
      .json({ message: "Error en el servidor", error: error.message });
  }
});

// Endpoint para obtener el dinero de la caja
app.get("/api/cash", async (req, res) => {
  try {
    // Obtener todas la mesas
    const cash = await CashRegister.findOne();
    const cashMoney = cash.money;
    res.status(200).json({money: cashMoney});
  } catch (error) {
    res
      .status(500)
      .json({ message: "Error en el servidor", error: error.message });
  }
});

// ENDPOINTS PARA MOBILE
// Endpoint para recuperar el estado de una mesa para saber si esta esperendo o no
app.get("/api/tables/:id/waiting-order", async (req, res) => {
  try {
    // Recuperar el id de la mesa
    const { id } = req.params;

    // Busamos la mesa por el id y recuperamos el campo que nos interesa
    const table = await Table.findById(id).select("waitingOrder");

    // Si no se encuentra la mesa devolvemos el mensaje de error
    if (!table) {
      return res.status(404).json({ message: "No se pudo encontrar la mesa" });
    }

    // Devolvemos solo el estado de waitingOrder
    res.status(200).json({
      tableId: id,
      waitingOrder: table.waitingOrder,
    });
  } catch (error) {
    res
    .status(500)
    .json({ message: "Error en el servidor", error: error.message });
  }
});

// Endpoint para ocupar una mesa
app.post("/api/tables/select", async (req, res) => {
  // Recuperar el id de la mesa
  const { tableId } = req.body;

  // Verificar que se recibe el id de la mesa
  if (!tableId)
    return res
      .status(400)
      .json({ message: "Error al recuperar el ID de la mesa" });

  // Encontrar la mesa a ocupar
  const table = await Table.findById({ _id: tableId });

  // Si no se encuentra la mesa devolvemos el mensaje de error
  if (!table)
    return res.status(404).json({ message: "No se puedo encontrar la mesa" });

  // Creamos el id de la sesion actual
  const sessionId = randomUUID();

  // Actulizamos mesa para ocuparla
  table.isOcuppied = true;
  table.currentSessionId = sessionId;
  await table.save();

  // La mesa se ocupo exitosamente
  res.status(200).json({
    message: `Se ocupo la mesa nº ${table.name}`,
    sessionId: sessionId,
    table: { id: table._id, name: table.name },
  });
});

// Endpoint para recuperar los productos de la carta
app.get("/api/products", async (req, res) => {
  try {
    // Obtener todas los productos que tenemos
    const products = await Product.find();
    res.status(200).json(products);
  } catch (error) {
    res
      .status(500)
      .json({ message: "Error en el servidor", error: error.message });
  }
});

// Enpoint para recuperar las notificaciones sobre nuestros pedidos
app.post("/api/current-orders", async (req, res) => {
  try {
    // Recuperar el id de la sesion
    const { sessionId } = req.body;
    // Obtener todas las notificaciones de los pedidos de nustra mesa
    const orders = await Order.find({ sessionId: sessionId });
    res.status(200).json(orders);
  } catch (error) {
    res
      .status(500)
      .json({ message: "Error en el servidor", error: error.message });
  }
});

// Enpoint para recuperar los productos de las ordenes aceptadas
app.post("/api/current-orders-accepted", async (req, res) => {
  try {
    // Recuperar el id de la sesion
    const { sessionId } = req.body;
    // Obtener todas las notificaciones de los pedidos de nustra mesa
    const orders = await Order.find({ sessionId: sessionId, state: "Accepted" });

    // Calcular el total a pagar
    let totalPay = 0;
    for (const order of orders) {
      for (const product of order.contentOrder) {
        const quantity = product.quantity || 1;
        totalPay += product.price * quantity;
      }
    }

    // Caluclar el precio con el IVA
    const totalPayIva = Math.round(totalPay * 110) / 100;
    res.status(200).json({orders: orders, totalPay: totalPay, totalPayIva: totalPayIva});
  } catch (error) {
    res
      .status(500)
      .json({ message: "Error en el servidor", error: error.message });
  }
});

// Endpoint para hacer un pedido
app.post("/api/order", async (req, res) => {
  try {
    // Recuperar el id de la sesion y el contenido pedido por el usuario
    const { sessionId, contentOrder = [] } = req.body;

    // Verificar si recibimos el id de la sesión
    if (!sessionId) return res.status(400).json({ message: "Error al recuperar el ID de la sesión" });

    const pendingOrder = await Order.exists({sessionId, state: "Pending"})
    if (pendingOrder) return res.status(400).json({ message: "No puedes pedir más hasta que se haya cancelado o aceptado tu pedido anterior" });

    // Encontrar la mesa que solicito el pedido
    const table = await Table.findOne({ currentSessionId: sessionId });

    // Si no se encuentra la mesa devolvemos el mensaje de error
    if (!table)
      return res.status(404).json({ message: "No se puedo encontrar la mesa" });

    // Generar el numero de pedido
    const orderCount = await Order.countDocuments();
    const orderNumber = orderCount + 1;

    // Creamos el pedido
    const order = await Order.create({
      number: orderNumber,
      state: "Pending",
      oringTable: table.name,
      sessionId: sessionId,
      contentOrder: contentOrder
    });

    // Actualizaciones en la mesa para si está esperando el pedido
    table.waitingOrder = true;
    await table.save();

    // El pedido se creo exitosamente
    res.status(200).json({ message: `Creado el pedido nº ${orderNumber}`, order });

  } catch (error) {
    res
      .status(500)
      .json({ message: "Error en el servidor", error: error.message });
  }
});

// Endpoint para pagar y liberar la mesa
app.post("/api/pay", async (req, res) => {
  try {
    // Recuperar el id de la sesion
    const { sessionId, totalPayIva } = req.body;

    // Verificar si recibimos el id de la sesión
    if (!sessionId) return res.status(400).json({ message: "Error al recuperar el ID de la sesión" });

    // Encontrar la mesa que solicito el pedido
    const table = await Table.findOne({ currentSessionId: sessionId });

    // Si no se encuentra la mesa devolvemos el mensaje de error
    if (!table)
      return res.status(404).json({ message: "No se puedo encontrar la mesa" });

    // Si todavía hay pedidos pendientes no se puede pagar
    const pendingsOrdersExists = await Order.exists({ sessionId, state: "Pending" });
    if (pendingsOrdersExists) return res.status(409).json({ message: "No se puede pagar porque aún hay pedidos pendientes" });

    // Actualizar el dinero de la caja
    await CashRegister.updateOne({}, { $inc: { money: totalPayIva } });

    // Liberar la mesa
    table.isOcuppied = false;
    table.waitingOrder = false;
    table.currentSessionId = null;
    await table.save();

    // Se pago y se libero la mesa exitosamente
    res.status(200).json({ message: `Cuenta pagada y mesa liberada` });

  } catch (error) {
    res
      .status(500)
      .json({ message: "Error en el servidor", error: error.message });
  }
});

// Arrancamos el servidor
const PORT = process.env.PORT || 5000;
app.listen(PORT, () =>
  console.log(`🚀 Servidor corriendo en http://localhost:${PORT}`)
);
