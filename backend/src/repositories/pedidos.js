const { ejecutar } = require('../config/db');

const aPedido = (r) => r && ({
  id: r.id,
  clienteId: r.cliente_id,
  cliente: r.cliente,
  responsableId: r.responsable_id,
  ventaId: r.venta_id,
  modalidad: r.modalidad,
  estado: r.estado,
  notas: r.notas,
  fechaCreacion: r.fecha_creacion,
});

const BASE = 'SELECT p.*, c.nombre AS cliente FROM pedido p JOIN cliente c ON c.id = p.cliente_id';

async function incluirDetalles(pedidos, conn = null) {
  if (!pedidos.length) return pedidos;
  const ids = pedidos.map((p) => p.id);
  const marcadores = ids.map(() => '?').join(', ');
  const filas = await ejecutar(
    'SELECT pedido_id, producto_id, codigo_producto, nombre_producto, cantidad, precio_unitario ' +
    'FROM detalle_pedido WHERE pedido_id IN (' + marcadores + ') ORDER BY pedido_id, nombre_producto',
    ids,
    conn,
  );
  const porPedido = new Map();
  for (const fila of filas) {
    const linea = {
      productoId: fila.producto_id,
      codigo: fila.codigo_producto,
      nombre: fila.nombre_producto,
      cantidad: fila.cantidad,
      precioUnitario: Number(fila.precio_unitario),
    };
    if (!porPedido.has(fila.pedido_id)) porPedido.set(fila.pedido_id, []);
    porPedido.get(fila.pedido_id).push(linea);
  }
  return pedidos.map((pedido) => {
    const lineas = porPedido.get(pedido.id) || [];
    const total = Math.round((lineas.reduce((s, l) => s + l.cantidad * l.precioUnitario, 0) + Number.EPSILON) * 100) / 100;
    return { ...pedido, lineas, total };
  });
}

exports.obtener = async (id, conn) => {
  const fila = (await ejecutar(BASE + ' WHERE p.id = ?', [id], conn))[0];
  if (!fila) return null;
  return (await incluirDetalles([aPedido(fila)], conn))[0];
};

exports.listar = async ({ estado }) => {
  const filas = estado
    ? await ejecutar(BASE + ' WHERE p.estado = ? ORDER BY p.id DESC LIMIT 300', [estado])
    : await ejecutar(BASE + ' ORDER BY p.id DESC LIMIT 300');
  return incluirDetalles(filas.map(aPedido));
};

exports.crear = async ({ clienteId, responsableId, modalidad, estado, notas }, conn) =>
  (await ejecutar(
    'INSERT INTO pedido (cliente_id, responsable_id, modalidad, estado, notas) VALUES (?, ?, ?, ?, ?)',
    [clienteId, responsableId, modalidad, estado, notas],
    conn,
  )).insertId;

exports.agregarDetalles = async (pedidoId, lineas, conn) => {
  for (const linea of lineas) {
    await ejecutar(
      'INSERT INTO detalle_pedido (pedido_id, producto_id, codigo_producto, nombre_producto, cantidad, precio_unitario) VALUES (?, ?, ?, ?, ?, ?)',
      [pedidoId, linea.productoId, linea.codigo, linea.nombre, linea.cantidad, linea.precioUnitario],
      conn,
    );
  }
};

exports.actualizarEstado = (id, estado, conn) =>
  ejecutar('UPDATE pedido SET estado = ? WHERE id = ?', [estado, id], conn);

exports.vincularVenta = (id, ventaId, conn) =>
  ejecutar('UPDATE pedido SET venta_id = ? WHERE id = ?', [ventaId, id], conn);
