const { entorno } = require('./helpers/fakes');
const { crearPedidosService } = require('../src/services/pedidosService');

const actor = { id: 2, nombre: 'Vendedora', rol: 'vendedor' };
const pedidoBase = {
  clienteId: 1,
  modalidad: 'recojo',
  notas: 'Pasar por la tarde',
  lineas: [{ productoId: 1, cantidad: 2 }, { productoId: 2, cantidad: 1 }],
};

describe('pedidosService', () => {
  test('registra productos, cantidades y total sin descontar stock antes de la venta', async () => {
    const { almacen, db, repos } = entorno();
    const servicio = crearPedidosService({ db, repos });

    const resultado = await servicio.crear(pedidoBase, actor);

    expect(resultado.id).toBe(1);
    expect(resultado.total).toBe(11.5);
    expect(resultado.lineas).toHaveLength(2);
    expect(resultado.lineas[0]).toMatchObject({
      productoId: 1,
      nombre: 'Arroz 1 kg',
      cantidad: 2,
      precioUnitario: 4.5,
    });
    expect(almacen.productos.find((p) => p.id === 1).stock).toBe(10);
    expect(almacen.detallesPedido).toHaveLength(2);
    expect(almacen.bitacora[0].accion).toBe('PEDIDO_CREADO');
    expect(db.commits).toBe(1);
  });

  test('rechaza pedidos sin productos', async () => {
    const { db, repos } = entorno();
    const servicio = crearPedidosService({ db, repos });

    await expect(servicio.crear({ ...pedidoBase, lineas: [] }, actor))
      .rejects.toThrow('al menos un producto');
    expect(db.rollbacks).toBe(0);
  });

  test('rechaza cantidades mayores al stock disponible', async () => {
    const { almacen, db, repos } = entorno();
    const servicio = crearPedidosService({ db, repos });

    await expect(servicio.crear({
      ...pedidoBase,
      lineas: [{ productoId: 2, cantidad: 3 }],
    }, actor)).rejects.toMatchObject({ codigo: 'STOCK_INSUFICIENTE' });

    expect(almacen.pedidos).toHaveLength(0);
    expect(db.rollbacks).toBe(1);
  });

  test('rechaza productos inactivos', async () => {
    const { repos, db } = entorno();
    const servicio = crearPedidosService({ db, repos });

    await expect(servicio.crear({
      ...pedidoBase,
      lineas: [{ productoId: 3, cantidad: 1 }],
    }, actor)).rejects.toMatchObject({ codigo: 'NO_ENCONTRADO' });
  });

  test('revierte el pedido si falla el guardado del detalle', async () => {
    const { almacen, repos, db } = entorno();
    const servicio = crearPedidosService({ db, repos });
    almacen.fallarEn = 'agregarDetalles';

    await expect(servicio.crear(pedidoBase, actor)).rejects.toThrow('falla simulada');
    expect(almacen.pedidos).toHaveLength(0);
    expect(almacen.detallesPedido).toHaveLength(0);
    expect(almacen.bitacora).toHaveLength(0);
    expect(db.rollbacks).toBe(1);
  });

  test('permite avanzar y cancelar pedidos sin romper el flujo de estados', async () => {
    const { repos, db } = entorno();
    const servicio = crearPedidosService({ db, repos });
    const creado = await servicio.crear(pedidoBase, actor);

    await expect(servicio.avanzar(creado.id, actor))
      .resolves.toMatchObject({ id: creado.id, estado: 'en_preparacion' });
    await expect(servicio.cancelar(creado.id, actor))
      .resolves.toMatchObject({ id: creado.id, estado: 'cancelado' });
  });
});
