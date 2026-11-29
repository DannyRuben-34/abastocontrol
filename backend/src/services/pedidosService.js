// RF-08 Pedidos con estados, modalidad y detalle de productos.
const { AppError } = require('../utils/errors');
const { entero, texto, elegir, redondear } = require('../utils/validar');
const estadoPedido = require('../domain/estadoPedido');

const MODALIDADES = ['recojo', 'reparto'];

function consolidarLineas(lineas) {
  if (!Array.isArray(lineas) || lineas.length === 0) {
    throw new AppError(400, 'El pedido debe incluir al menos un producto', 'DATO_INVALIDO');
  }
  const porProducto = new Map();
  for (const linea of lineas) {
    if (!linea || typeof linea !== 'object') {
      throw new AppError(400, 'Cada línea del pedido debe contener un producto y una cantidad', 'DATO_INVALIDO');
    }
    const productoId = entero(linea.productoId, 'productoId');
    const cantidad = entero(linea.cantidad, 'cantidad');
    porProducto.set(productoId, (porProducto.get(productoId) || 0) + cantidad);
  }
  return [...porProducto].map(([productoId, cantidad]) => ({ productoId, cantidad }));
}

function crearPedidosService({ db = null, repos }) {
  async function transaccion(fn) {
    return db && typeof db.transaction === 'function' ? db.transaction(fn) : fn(null);
  }

  async function cargar(id, conn = null) {
    const pid = entero(id, 'id');
    const pedido = await repos.pedidos.obtener(pid, conn);
    if (!pedido) throw new AppError(404, 'Pedido no encontrado', 'NO_ENCONTRADO');
    return pedido;
  }

  async function crear({ clienteId, modalidad, notas, lineas }, actor) {
    const cid = entero(clienteId, 'clienteId');
    // Se permite omitir lineas solo para clientes antiguos de la API; la nueva interfaz exige productos.
    const solicitadas = lineas === undefined ? [] : consolidarLineas(lineas);
    const datos = {
      clienteId: cid,
      responsableId: actor.id,
      modalidad: elegir(modalidad, 'modalidad', MODALIDADES),
      estado: 'registrado',
      notas: texto(notas, 'notas', { max: 255, requerido: false }),
    };

    return transaccion(async (conn) => {
      const cliente = await repos.clientes.obtener(cid, conn);
      if (!cliente) throw new AppError(404, 'Cliente no encontrado', 'NO_ENCONTRADO');

      const detalle = [];
      let total = 0;
      for (const linea of solicitadas) {
        const producto = await repos.productos.obtenerParaActualizar(linea.productoId, conn);
        if (!producto || !producto.activo) {
          throw new AppError(404, 'Producto ' + linea.productoId + ' no encontrado o inactivo', 'NO_ENCONTRADO');
        }
        if (linea.cantidad > Number(producto.stock)) {
          throw new AppError(409, 'Stock insuficiente de ' + producto.nombre, 'STOCK_INSUFICIENTE', { disponible: producto.stock });
        }
        const precioUnitario = redondear(producto.precioVenta);
        detalle.push({
          productoId: producto.id,
          codigo: producto.codigo,
          nombre: producto.nombre,
          cantidad: linea.cantidad,
          precioUnitario,
        });
        total = redondear(total + precioUnitario * linea.cantidad);
      }

      const id = await repos.pedidos.crear(datos, conn);
      if (detalle.length && repos.pedidos.agregarDetalles) {
        await repos.pedidos.agregarDetalles(id, detalle, conn);
      }
      await repos.bitacora.registrar({
        usuarioId: actor.id,
        accion: 'PEDIDO_CREADO',
        entidad: 'pedido',
        idEntidad: id,
      }, conn);

      // El pedido conserva el precio y la cantidad solicitados. El stock se descuenta
      // al registrar la venta, no al crear la solicitud.
      return { id, ...datos, lineas: detalle, total };
    });
  }

  async function avanzar(id, actor) {
    return transaccion(async (conn) => {
      const pedido = await cargar(id, conn);
      const nuevo = estadoPedido.siguiente(pedido.estado);
      await repos.pedidos.actualizarEstado(pedido.id, nuevo, conn);
      await repos.bitacora.registrar({
        usuarioId: actor.id,
        accion: 'PEDIDO_' + nuevo.toUpperCase(),
        entidad: 'pedido',
        idEntidad: pedido.id,
      }, conn);
      return { id: pedido.id, estado: nuevo };
    });
  }

  async function cancelar(id, actor) {
    return transaccion(async (conn) => {
      const pedido = await cargar(id, conn);
      const nuevo = estadoPedido.validarCancelacion(pedido.estado);
      await repos.pedidos.actualizarEstado(pedido.id, nuevo, conn);
      await repos.bitacora.registrar({
        usuarioId: actor.id,
        accion: 'PEDIDO_CANCELADO',
        entidad: 'pedido',
        idEntidad: pedido.id,
      }, conn);
      return { id: pedido.id, estado: nuevo };
    });
  }

  async function vincularVenta(id, ventaId, actor) {
    const pedido = await cargar(id);
    const vid = entero(ventaId, 'ventaId');
    const venta = await repos.ventas.obtener(vid);
    if (!venta) throw new AppError(404, 'Venta no encontrada', 'NO_ENCONTRADO');
    await repos.pedidos.vincularVenta(pedido.id, vid);
    await repos.bitacora.registrar({ usuarioId: actor.id, accion: 'PEDIDO_VINCULADO', entidad: 'pedido', idEntidad: pedido.id });
    return { id: pedido.id, ventaId: vid };
  }

  async function listar({ estado } = {}) {
    if (estado) elegir(estado, 'estado', estadoPedido.ESTADOS);
    return repos.pedidos.listar({ estado: estado || null });
  }

  return { crear, avanzar, cancelar, vincularVenta, listar };
}

module.exports = { crearPedidosService, MODALIDADES, consolidarLineas };
